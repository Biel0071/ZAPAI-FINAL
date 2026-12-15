/**
 * Baileys session factory + all lifecycle listeners.
 * Extracted from whatsappService.legacy.js (Phase 2c — final).
 *
 * `createStableSession({ sessionName, io, callbacks... })` is the single
 * entry-point that:
 *   1. Ensures session folder + auth state.
 *   2. Opens a Baileys socket with the correct browser/version headers.
 *   3. Registers the `connection.update` / `messages.upsert` /
 *      `messages.update` listeners and the reconnect lifecycle state
 *      machine (QR → connected → close → reconnect w/ backoff / logout).
 *   4. Delegates persistence, realtime emission and AI auto-reply to the
 *      migrated helper modules. No module-scoped mutable state lives here
 *      — `activeSessions` comes from `state/registry` so mutations remain
 *      shared with the legacy facade and with `chat/operations`.
 *
 * This file is purposefully large and mostly unchanged from the legacy
 * implementation. The semantics are identical; only the imports and the
 * source-of-truth for the connection flag (now `sessionStateService`,
 * not `global.whatsappSession`) differ.
 */

const fs = require('fs/promises');
const path = require('path');
const pino = require('pino');


const sessionStateService = require('../../sessionStateService');
const enterpriseQueueService = require('../../enterprise/queue-service');
const enterpriseAiService = require('../../enterprise/ai-service');
const enterpriseMessageService = require('../../enterprise/message-service');
const enterpriseRealtimeService = require('../../enterprise/realtime-service');
const { getAgentByName, pickRandomAgent } = require('../../../src/infrastructure/config/agents');
const MessageAuditService = require('../../messageAuditService');
const agentMemoryGraphService = require('../../agentMemoryGraphService');

const {
  DEFAULT_SESSION,
  normalizePhone,
  normalizeSessionName,
} = require('../shared/identifiers');
const { toUnixMillis } = require('../shared/time');
const { extractMessageText, getMediaDescriptor, unwrapMessageContent } = require('../inbound/parser');
const { buildInboundDebugPayload } = require('../inbound/debug');
const {
  buildRealtimeDeduplicationKey,
  downloadMedia,
  extractMessageLidPairs,
  formatInboundSavedMessage,
  persistInboundMessageFallback,
  persistRealtimeMessage,
  shouldProcessGlobalMessageId,
  shouldProcessRealtimeMessage,
} = require('../inbound/pipeline');
const {
  buildRealtimeIncomingMessage,
  createRealtimeChatState,
  ensureRealtimeStore,
  getMessagePreview,
  getRecentChatHistory,
  isValidRealtimeChatId,
  normalizeContactKey,
  pruneChatMessages,
  resolveContactForChat,
} = require('../realtime/chatState');
const { buildRealtimeMediaPayload } = require('../realtime/payloads');
const {
  emitChatsLoaded,
  emitConnectionUpdate,
  emitInboundRealtimeMessage,
  emitMessageUpdates,
  emitSessionStatus,
} = require('../realtime/events');
const {
  emitRealtimeMetrics,
  shouldEmitMetricsForMessage,
} = require('../realtime/metrics');
const { toQrDataUrl } = require('./qr');
const { sessionPhoneFromSock } = require('./sock');
const { getConnectionCloseCode, isTerminalDisconnect, shouldReconnect } = require('./reconnect');
const {
  safeCreateSessionRecord,
  safeUpdateSessionStatus,
} = require('./persistence');
const { logSessionEvent, pushConnectionLog } = require('./logger');
const { isPendingSystemOutbound, sendMessage, sendAudio, sendMediaMessage } = require('../outbound/senders');
const { shouldMarkWhatsappDevice } = require('../outbound/originPolicy');
const quickReplyService = require('../../quickReplyService');
const { saveMessage } = require('../chat/operations');
const { activeSessions } = require('../state/registry');
const contactsEngine = require('../../contactsEngine');
const runtimeEngine = require('../../runtimeEngine');
const sessionRegistry = require('../../sessionRegistry');
const conversationRuntimeService = require('../../../src/messaging/inbox/inbox/services/ConversationRuntimeService');
const messageAckPipeline = require('../../messageAckPipeline');
const messageRepository = require('../../../src/data/repositories/messageRepository');
const conversationRepository = require('../../../src/data/repositories/conversationRepository');
const { getAutomationPermission } = require('../../../src/infrastructure/config/aiToggle');
const { getCanonicalSessionsDirectory, getSessionPath } = require('./sessionPaths');

const SESSIONS_DIRECTORY = getCanonicalSessionsDirectory();
const DEFAULT_RECONNECT_DELAY_MS = 3000;
const RECONNECT_BACKOFF_BASE_MS = Math.max(
  500,
  Number(process.env.WHATSAPP_RECONNECT_BACKOFF_BASE_MS || DEFAULT_RECONNECT_DELAY_MS)
);
const RECONNECT_BACKOFF_MAX_MS = Math.max(
  RECONNECT_BACKOFF_BASE_MS,
  Number(process.env.WHATSAPP_RECONNECT_BACKOFF_MAX_MS || 60_000)
);
const MAX_RECONNECT_REQUESTS = Math.max(
  1,
  Number(process.env.WHATSAPP_MAX_RECONNECT_REQUESTS || 1000)
);
// QR timeout: if the user does not scan the QR within this window the session
// is closed (but auth folder IS preserved so future start reuses credentials).
const QR_TIMEOUT_MS = Math.max(
  30_000,
  Number(process.env.WHATSAPP_QR_TIMEOUT_MS || 2 * 60_000)
);
const INITIAL_CHAT_HISTORY_LIMIT = 50;

function toFiniteNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function randomDelayFromProfile(profile = {}, defaults = { minMs: 1000, maxMs: 3000 }) {
  const minMs = Math.max(0, toFiniteNumber(profile.minMs, defaults.minMs));
  const maxMs = Math.max(minMs, toFiniteNumber(profile.maxMs, defaults.maxMs));
  if (maxMs === minMs) return minMs;
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function computeReconnectDelay(attempt) {
  const safeAttempt = Math.max(1, Number(attempt) || 1);
  const delays = [5000, 15000, 30000, 60000, 120000];
  return delays[safeAttempt - 1] || 120000;
}

// --- Enterprise queue bootstrap (once per process) ------------------------

let enterpriseQueueBootstrapped = false;

function ensureEnterpriseQueues() {
  if (enterpriseQueueBootstrapped) {
    return;
  }

  enterpriseQueueBootstrapped = true;

  enterpriseQueueService.registerWorker(
    enterpriseQueueService.QUEUE_NAMES.inboundMessages,
    async (payload) => payload
  );
  enterpriseQueueService.registerWorker(
    enterpriseQueueService.QUEUE_NAMES.outboundMessages,
    async (payload) => payload
  );
  enterpriseQueueService.registerWorker(
    enterpriseQueueService.QUEUE_NAMES.mediaJobs,
    async (payload) => payload
  );
  enterpriseQueueService.registerWorker(
    enterpriseQueueService.QUEUE_NAMES.aiJobs,
    async (payload) => payload
  );

  enterpriseQueueService.initialize().catch((error) => {
    // eslint-disable-next-line no-console
    console.warn('[QUEUE] Failed to initialize enterprise queue:', error?.message || error);
  });
}

// --- Session-folder management -------------------------------------------

async function ensureSessionsDirectory() {
  await fs.mkdir(SESSIONS_DIRECTORY, { recursive: true });
}

async function ensureSessionPath(sessionName) {
  await ensureSessionsDirectory();
  const normalizedSessionName = normalizeSessionName(sessionName);
  const sessionPath = getSessionPath(normalizedSessionName);

  // eslint-disable-next-line no-console
  console.log('Creating session:', normalizedSessionName);
  // eslint-disable-next-line no-console
  console.log('Session folder:', `sessions/${normalizedSessionName}`);

  await fs.mkdir(sessionPath, { recursive: true });
  return {
    normalizedSessionName,
    sessionPath,
  };
}

// --- Realtime store helpers (media preview, store upsert, history load) ---

async function buildMediaEventPayload(msg = {}, companyId) {
  const chatId = msg?.key?.remoteJid || null;

  if (!isValidRealtimeChatId(chatId)) {
    return null;
  }

  const normalizedMessage = unwrapMessageContent(msg.message || {});
  const { mediaMessage, mediaType } = getMediaDescriptor(normalizedMessage);

  if (!mediaMessage || !mediaType || !['image', 'audio', 'video', 'document', 'sticker'].includes(mediaType)) {
    return null;
  }

  let mediaUrl = null;

  try {
    const downloaded = await downloadMedia(mediaMessage, mediaType, companyId);
    mediaUrl = downloaded?.url || downloaded?.filePath || null;
  } catch {
    mediaUrl = null;
  }

  return {
    caption:
      normalizedMessage?.imageMessage?.caption ||
      normalizedMessage?.videoMessage?.caption ||
      normalizedMessage?.documentMessage?.caption ||
      '',
    type: mediaType,
    url: mediaUrl,
  };
}

function addMessageToRealtimeStore(session, message, chatMeta = {}) {
  if (!isValidRealtimeChatId(message?.chatId)) {
    return null;
  }

  const store = ensureRealtimeStore(session);

  if (!store.chats[message.chatId]) {
    store.chats[message.chatId] = createRealtimeChatState({
      chatId: message.chatId,
      isGroup: String(message.chatId).endsWith('@g.us'),
      name: chatMeta.name || message.chatId,
    });
  }

  const chatStore = store.chats[message.chatId];

  if (chatMeta.name) {
    chatStore.name = chatMeta.name;
  }

  if (!Array.isArray(chatStore.messages)) {
    chatStore.messages = [];
  }

  chatStore.messages.push(message);
  chatStore.messages = pruneChatMessages(chatStore.messages);
  chatStore.lastMessage = String(message?.text || '');
  chatStore.updatedAt = Date.now();

  return chatStore;
}

async function loadRealtimeHistory({ io, session, sock }) {
  const store = ensureRealtimeStore(session);
  const socketServer = io || global.io;

  if (!socketServer || !sock) {
    return;
  }

  const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
  const sessionId = session.sessionId || session.sessionName || 'default';

  store.contacts = store.contacts || Object.create(null);
  store.chats = store.chats || Object.create(null);

  // 1. Process contacts if exposed by socket adapter
  const contacts = typeof sock.getContacts === 'function' ? await sock.getContacts().catch(() => []) : [];
  for (const contact of Array.isArray(contacts) ? contacts : []) {
    const id = contact?.id || contact?.jid || contact?.phone || '';
    if (!id) continue;
    store.contacts[id] = contact;
    const normalizedId = normalizeContactKey(id);
    if (normalizedId) store.contacts[normalizedId] = contact;
  }

  // 2. Hydrate contacts from PostgreSQL leads
  try {
    const { pool } = require('../../../src/infrastructure/config/database');
    const leadsRes = await pool.query(
      `SELECT phone, name, remote_jid, profile_picture_url FROM leads WHERE company_id = $1 ORDER BY id DESC LIMIT 200`,
      [companyId]
    );
    for (const lead of leadsRes.rows || []) {
      const id = lead.remote_jid || (lead.phone ? `${lead.phone}@s.whatsapp.net` : null);
      if (id) {
        store.contacts[id] = { id, name: lead.name, notify: lead.name, phone: lead.phone, imgUrl: lead.profile_picture_url };
        const norm = normalizeContactKey(id);
        if (norm) store.contacts[norm] = store.contacts[id];
      }
    }
  } catch (err) {
    console.warn(`[WHATSAPP] Failed to hydrate contacts from DB: ${err?.message || err}`);
  }

  const uniqueContacts = Array.from(new Set(Object.values(store.contacts))).filter(Boolean);
  if (uniqueContacts.length > 0) {
    socketServer.emit('contacts_loaded', uniqueContacts);
  }

  // 3. Hydrate chats from PostgreSQL conversations and recent messages
  try {
    const { pool } = require('../../../src/infrastructure/config/database');
    const convsRes = await pool.query(
      `SELECT c.id, c.remote_jid, c.status, c.unread_count, c.last_message, c.last_message_at, c.updated_at,
              l.name AS contact_name, l.phone AS contact_phone
       FROM conversations c
       LEFT JOIN leads l ON l.id = c.lead_id AND l.company_id = c.company_id
       WHERE c.company_id = $1 AND (c.session_id = $2 OR c.session_id IS NULL OR c.session_id = 'main' OR c.session_id = 'default')
       ORDER BY COALESCE(c.last_message_at, c.updated_at, c.created_at) DESC
       LIMIT 100`,
      [companyId, sessionId]
    );

    for (const conv of convsRes.rows || []) {
      const chatId = conv.remote_jid || (conv.contact_phone ? `${conv.contact_phone}@s.whatsapp.net` : null);
      if (!chatId) continue;
      const isGroup = String(chatId).endsWith('@g.us');
      const name = conv.contact_name || conv.contact_phone || chatId;
      const isArchived = conv.status === 'archived';

      if (!store.chats[chatId]) {
        store.chats[chatId] = createRealtimeChatState({
          chatId,
          isGroup,
          name,
          archived: isArchived,
        });
      }
      store.chats[chatId].name = name;
      store.chats[chatId].lastMessage = conv.last_message || '';
      store.chats[chatId].unreadCount = Number(conv.unread_count || 0);
      store.chats[chatId].updatedAt = new Date(conv.last_message_at || conv.updated_at || Date.now()).getTime();
    }
  } catch (err) {
    console.warn(`[WHATSAPP] Failed to hydrate chats from DB: ${err?.message || err}`);
  }

  emitChatsLoaded(socketServer, store);
  emitRealtimeMetrics(socketServer, store);
}

// --- AI auto-reply --------------------------------------------------------

async function isAIReplyStillAllowed({ chatId, conversationId, session }) {
  const tenantId = session?.companyId;
  if (!(await getAutomationPermission({ companyId: tenantId, sessionId: session?.sessionId, phone: chatId })).allowed
    || session?.systemConnected === false || session?.automationPaused === true) {
    return false;
  }

  try {
    let conversation = conversationId
      ? await conversationRepository.getConversationById(conversationId, tenantId)
      : null;
    if (!conversation) {
      conversation = await conversationRepository.getConversationByPhone(
        normalizePhone(chatId),
        tenantId,
        session?.sessionId || DEFAULT_SESSION
      );
    }
    return Boolean(
      conversation &&
      String(conversation.companyId || conversation.company_id) === tenantId &&
      String(conversation.sessionId || conversation.session_id) === session.sessionId &&
      conversation.aiEnabled !== false &&
      conversation.ai_enabled !== false
    );
  } catch (error) {
    console.error('[WHATSAPP_AI] Failed final AI permission check:', error?.message || error);
    return false;
  }
}

async function runAIForChat({ chatId, incomingFormattedMessage, session, sock, inFlightRecord = null }) {
  // Short-circuit automated replies if:
  // (0) it is a group chat
  if (String(chatId).endsWith('@g.us')) {
    console.log(`[WHATSAPP_AI] Skipping AI auto-reply for group chat ${chatId}`);
    return null;
  }

  // (0.1) In-flight cancellation check
  if (inFlightRecord?.abort) {
    console.log(`[WHATSAPP_AI] [SMART-CANCEL] Aborting runAIForChat for ${chatId} prior to processing: newer message received.`);
    return null;
  }

  const tenantId = session?.companyId;
  const companyId = tenantId;
  const beforeSend = () => {
    if (inFlightRecord?.abort) {
      console.log(`[WHATSAPP_AI] [SMART-CANCEL] Aborting send for ${chatId}: client sent a newer message.`);
      return false;
    }
    return isAIReplyStillAllowed({ chatId, conversationId: incomingFormattedMessage?.conversationId, session });
  };
  const automationPermission = await getAutomationPermission({ companyId: tenantId, sessionId: session?.sessionId, phone: chatId });
  if (!automationPermission.allowed) {
    console.log(`[WHATSAPP_AI] Automatic reply blocked: ${automationPermission.reason}`);
    return null;
  }

  // (b) session systemConnected is OFF
  if (session && (session.systemConnected === false || session.automationPaused === true)) {
    console.log(`[WHATSAPP_AI] Session ${session.sessionId || 'unknown'} is not enabled for AI. Short-circuiting response for ${chatId}.`);
    return null;
  }

  const store = ensureRealtimeStore(session);
  let chat = store.chats?.[chatId];

  // (c) conversation AI is OFF (checking authoritative database value)
  let conversationAIEnabled = chat ? chat.aiEnabled !== false : true;
  let fresh = null;
  try {
    const normalizedPhone = normalizePhone(chatId);
    if (incomingFormattedMessage?.conversationId) {
      fresh = await conversationRepository.getConversationById(incomingFormattedMessage.conversationId, tenantId).catch(() => null);
    }
    if (!fresh) {
      fresh = await conversationRepository.getConversationByPhone(
        normalizedPhone,
        tenantId,
        session?.sessionId || DEFAULT_SESSION
      ).catch(() => null);
    }
    if (fresh) {
      conversationAIEnabled = fresh.aiEnabled !== false && fresh.ai_enabled !== false;
      if (!chat) {
        chat = createRealtimeChatState({
          chatId,
          isGroup: String(chatId).endsWith('@g.us'),
          name: fresh.name || fresh.contact_name || normalizedPhone,
          archived: fresh.status === 'archived',
        });
        chat.conversationId = fresh.id;
        chat.aiEnabled = conversationAIEnabled;
        store.chats[chatId] = chat;
      }
    }
    if (chat && (!Array.isArray(chat.messages) || chat.messages.length === 0) && fresh?.id) {
      const dbMsgs = await messageRepository.findByConversationId(fresh.id, tenantId).catch(() => []);
      if (Array.isArray(dbMsgs) && dbMsgs.length > 0) {
        chat.messages = dbMsgs.slice(-15).map((m) => ({
          id: m.id,
          chatId,
          conversationId: fresh.id,
          fromMe: Boolean(m.fromMe ?? m.from_me),
          text: m.transcription || m.content || m.text || '',
          timestamp: m.timestamp || m.createdAt || m.created_at,
          type: m.mediaType || m.type || 'text',
        }));
      }
    }
  } catch (err) {
    console.error('[WHATSAPP_AI] Failed to fetch authoritative chat AI setting from database:', err.message);
  }

  const hasDeactivation = (fresh?.tags || []).some((t) => {
    const s = String(t).toLowerCase();
    return [
      'desativado',
      'ai_desativado',
      'pausado',
      'intervencao',
      'intervencao_humana',
      'atendimento_manual',
      'manual',
      'nao_reativar',
      'aguarda_pix',
      'pago',
      'finalizado',
      'followup_desativado',
      'followup_esgotado',
    ].some((k) => s.includes(k));
  });

  const isPermanentlyDisabled =
    !conversationAIEnabled ||
    hasDeactivation ||
    ['paused', 'closed', 'finalizado', 'pago', 'pending_human', 'intervencao_humana'].includes(fresh?.status) ||
    ['intervencao_humana', 'fechado', 'perdido', 'cancelado', 'aguardando_pix', 'finalizado', 'pago'].includes(fresh?.funnel_stage);

  if (isPermanentlyDisabled) {
    console.log(`[WHATSAPP_AI] AI is paused/deactivated for conversation ${chatId}. Skipping AI response.`);
    return null;
  }

  const runtimeCheck = conversationRuntimeService.refreshExpiredHumanTakeover(store, fresh?.id || incomingFormattedMessage?.conversationId || chat?.conversationId);
  if (runtimeCheck.runtime?.controlMode === 'human_active' || runtimeCheck.runtime?.controlMode === 'paused_ai') {
    console.log('[WHATSAPP_AI] Human takeover active for ' + chatId + '. Skipping AI until ' + runtimeCheck.runtime.aiPausedUntil + '.');
    return null;
  }

  if (runtimeCheck.expired && fresh?.id && !isPermanentlyDisabled) {
    await conversationRepository.updateConversationState(fresh.id, { aiEnabled: true });
    conversationAIEnabled = true;
    if (chat) chat.aiEnabled = true;
    console.log('[WHATSAPP_AI] Human takeover expired for ' + chatId + '. AI re-enabled legitimately.');
  }

  if (
    !chat ||
    chat.archived === true ||
    chat.aiEnabled === false ||
    !conversationAIEnabled ||
    incomingFormattedMessage?.fromMe
  ) {
    return null;
  }

  const messageText = String(incomingFormattedMessage?.text || '').trim();
  const messageType = incomingFormattedMessage?.mediaType || incomingFormattedMessage?.type || 'text';

  if (!messageText || !isMessageActionable(messageText, messageType)) {
    console.log(`[WHATSAPP_AI] Skipping AI for non-actionable message (text: "${messageText}", type: "${messageType}").`);
    return null;
  }

  // Opportunistic street/CEP/city geolocation upgrade from customer message (non-blocking)
  require('../../geo/customerGeoResolver')
    .maybeUpgradeFromInboundMessage({
      companyId,
      conversationId: fresh?.id || incomingFormattedMessage?.conversationId || null,
      phone: normalizePhone(chatId),
      text: messageText,
    })
    .catch(() => {});

  const contact = resolveContactForChat(store, chatId);
  // Resolve active DB attendant for this WhatsApp connection first so absorbed prompt & delays apply
  let agent = await require('../../../src/ai/agents/services/aiAgentService')
    .resolveActiveAgentForSession(tenantId, session?.sessionId || DEFAULT_SESSION)
    .catch(() => null);
  if (!agent) {
    agent = getAgentByName(chat.assignedTo, tenantId);
  }
  // Ensure the assigned attendant is NEVER ZAIBOT (which is exclusively the platform system assistant)
  if (!agent || agent.isPlatformAssistant || String(agent.key || '').toLowerCase() === 'zaibot' || String(agent.name || '').toLowerCase() === 'zaibot') {
    agent = pickRandomAgent(tenantId) || getAgentByName('Camila', tenantId) || {
      name: 'Camila',
      key: 'camila',
      role: 'Vendas & Atendimento',
      personality: 'Você é a Camila, atendente oficial do Depósito Mais.',
    };
  }

  // Log AI_TRIGGERED step
  try {
    await MessageAuditService.logStep({
      messageId: incomingFormattedMessage?.id || null,
      conversationId: chat?.conversationId || null,
      phone: normalizePhone(chatId),
      step: 'AI_TRIGGERED',
      status: 'success',
      details: {
        agentName: agent?.name || chat.assignedTo || 'unknown',
        agentKey: agent?.key || 'unknown',
        chatId
      }
    });
  } catch (err) {
    console.error('[WHATSAPP] Failed to log AI_TRIGGERED:', err);
  }

  let aiResult;
  const aiCallStartedAt = Date.now();
  try {
    const quickReplies = await quickReplyService.listQuickReplies({ companyId: session.companyId }).catch(() => []);
    aiResult = await enterpriseAiService.evaluateInboundAi({
      agent,
      chatId,
      conversationHistory: getRecentChatHistory(chat, 10),
      customerMessage: messageText,
      store: {
        activeCompanyId: tenantId,
        activePrompt: session.activePrompt,
        aiConfig: session?.aiConfig || { memorySettings: { enabled: true } },
        contact,
        isGroup: Boolean(chat?.isGroup),
        conversationSummary: fresh?.summary || chat?.summary || null,
        quickReplies,
      },
      forceAutoReply: conversationAIEnabled,
      conversationId: fresh?.id || incomingFormattedMessage?.conversationId || null,
      conversation: fresh || chat,
      sessionId: session?.sessionId || DEFAULT_SESSION,
    });
  } catch (error) {
    try {
      await MessageAuditService.logStep({
        messageId: incomingFormattedMessage?.id || null,
        conversationId: chat?.conversationId || null,
        phone: normalizePhone(chatId),
        step: 'AI_TRIGGERED',
        status: 'failed',
        errorMessage: error?.message || String(error),
        details: {
          agentName: agent?.name || chat.assignedTo || 'unknown',
          chatId
        }
      });
    } catch (err) {
      console.error('[WHATSAPP] Failed to log failed AI_TRIGGERED:', err);
    }
    throw error;
  }

  const aiElapsedMs = Date.now() - aiCallStartedAt;
  if (aiResult?.action === 'error' || aiResult?.requiresApiKey) {
    console.warn(`[WHATSAPP_AI] AI unavailable (${aiResult?.errorCode || 'API_PLATFORM_ERROR'}) for ${chatId}: ${aiResult?.error || ''}`);
    (session.io || global.io)?.emit('ai_error', {
      chatId,
      sessionId: session?.sessionId || DEFAULT_SESSION,
      companyId,
      errorCode: aiResult?.errorCode || 'API_PLATFORM_ERROR',
      requiresApiKey: Boolean(aiResult?.requiresApiKey),
      error: aiResult?.error || 'Motor API Platform indisponível.',
    });
    return null;
  }

  const safeResponse = String(aiResult?.response || '').trim();

  if (aiResult?.transferToHuman) {
    console.log(`[WHATSAPP_AI] Out of context / nonsense detected for ${chatId}. Transferring to human.`);
    const convId = fresh?.id || incomingFormattedMessage?.conversationId;
    if (convId) {
      await conversationRepository.updateConversationState(convId, {
        aiEnabled: false,
        status: 'pending_human',
      }).catch(() => {});

      const payloadUpdate = {
        ...(fresh || chat || {}),
        id: convId,
        aiEnabled: false,
        ai_enabled: false,
        status: 'pending_human',
        humanActive: true,
      };
      const sockIo = session.io || global.io;
      sockIo?.emit('conversation:update', payloadUpdate);
      sockIo?.emit('conversation_updated', payloadUpdate);
    }

    if (safeResponse) {
      await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
      await sleep(1500);
      const sent = await sendMessage(sock, chatId, safeResponse, { beforeSend });
      if (sent) {
        try {
          const persistedMsg = await enterpriseMessageService.persistInboundMessage({
            companyId,
            fromMe: true,
            text: safeResponse,
            name: agent?.name || 'Camila',
            phone: normalizePhone(chatId),
            timestamp: new Date().toISOString(),
            conversationId: convId,
            metadata: {
              action: 'handoff_human',
              agent: agent?.name || 'Camila',
              reason: 'out_of_context',
            },
          });
          const outgoingFormatted = {
            id: persistedMsg?.id || `msg-${Date.now()}`,
            conversationId: convId,
            chatId,
            sender: agent?.name || 'Camila',
            fromMe: true,
            text: safeResponse,
            timestamp: new Date().toISOString(),
            status: 'sent',
          };
          addMessageToRealtimeStore(session, outgoingFormatted);
          enterpriseRealtimeService.emitNewMessage(session.io || global.io, outgoingFormatted);
        } catch (err) {
          console.error('[WHATSAPP_AI] Failed to persist handoff message:', err.message);
        }
      }
    }

    try {
      await MessageAuditService.logStep({
        messageId: incomingFormattedMessage?.id || null,
        conversationId: convId || null,
        phone: normalizePhone(chatId),
        step: 'HANDOFF_TO_HUMAN',
        status: 'success',
        details: {
          reason: 'out_of_context',
          agentName: agent?.name || 'Camila',
          chatId,
        },
      });
    } catch (_) {}

    return null;
  }

  if (aiResult?.action === 'human' || (!safeResponse && !aiResult?.analysis?.trigger_quick_reply)) {
    return null;
  }

  if (aiResult?.action === 'suggest_reply') {
    (session.io || global.io)?.emit('ai_response', {
      chatId,
      confidence: aiResult?.confidence,
      response: safeResponse,
      suggested: true,
    });
    return null;
  }

  if (!safeResponse) {
    await enqueueAiQuickReply();
    return null;
  }

  const delayProfile = agent?.delayProfile || { minMs: 12000, maxMs: 25000 };
  const typingDelayProfile = agent?.typingDelayProfile || { minMs: 6000, maxMs: 14000 };

  const targetResponseDelayMs = Math.floor(Math.random() * (delayProfile.maxMs - delayProfile.minMs + 1)) + delayProfile.minMs;
  const responseDelayMs = Math.max(0, targetResponseDelayMs - aiElapsedMs);
  const msPorCaractere = agent?.msPorCaractere || 40;
  const typingDelayMs = Math.min(
    Math.max(safeResponse.length * msPorCaractere, typingDelayProfile.minMs),
    typingDelayProfile.maxMs
  );

  let mediaPath = null;
  let mediaType = 'text';
  let mimeType = null;
  let responseText = safeResponse;
  let sent = null;

  let shouldSendVoice = false;
  let voiceSettings = null;

  try {
    const audioGenerationService = require('../../audioGenerationService');
    const dbVoiceSettings = await audioGenerationService.getVoiceSettingsFromDb(companyId);
    
    // Merge agent specific settings with db settings
    voiceSettings = {
      ...(dbVoiceSettings || {}),
      voiceProvider: agent?.voiceProvider || dbVoiceSettings?.voiceProvider || 'api_platform',
      voiceGender: agent?.voiceGender || dbVoiceSettings?.voiceGender || 'female',
      voiceId: agent?.voiceId || dbVoiceSettings?.voiceId || '',
      voiceRule: agent?.voiceRule || dbVoiceSettings?.voiceRule || 'always',
    };

    const isAgentVoiceEnabled = agent?.voiceEnabled === true;
    if (isAgentVoiceEnabled) {
      const voiceRule = voiceSettings.voiceRule;
      const incomingType = incomingFormattedMessage?.mediaType || incomingFormattedMessage?.type;

      if (voiceRule === 'always') {
        shouldSendVoice = true;
      } else if (voiceRule === 'audio_inbound' || voiceRule === 'voice_in') {
        shouldSendVoice = incomingType === 'audio';
      } else if (voiceRule === 'smart') {
        const isAudioInbound = incomingType === 'audio';
        const isLongResponse = safeResponse.length > 150;
        const isGreeting = /^(ol[aá]|oi|bom\s+dia|boa\s+tarde|boa\s+noite)/i.test(safeResponse.trim());
        shouldSendVoice = isAudioInbound || isLongResponse || isGreeting;
        console.log(`[WHATSAPP_AI] Smart voice rule checked. isAudioInbound: ${isAudioInbound}, isLongResponse: ${isLongResponse}, isGreeting: ${isGreeting}. shouldSendVoice: ${shouldSendVoice}`);
      }
    }
  } catch (voiceCheckErr) {
    console.warn('[WHATSAPP_AI] Voice settings check failed:', voiceCheckErr.message);
  }

  if (shouldSendVoice && voiceSettings) {
    try {
      console.log(`[WHATSAPP_AI] Voice is enabled. Generating audio reply for chat: ${chatId}`);
      // 1. Emit presence "recording"
      await sock.presenceSubscribe(chatId).catch(() => {});
      await sock.sendPresenceUpdate('recording', chatId).catch(() => {});

      // 2. Rewrite text to spoken tone
      const spokenText = await rewriteToSpokenTone(safeResponse, companyId);
      responseText = spokenText;

      // 3. Generate voice note via API Platform
      const audioGenerationService = require('../../audioGenerationService');
      const voiceResult = await audioGenerationService.generateVoice({
        text: spokenText,
        companyId,
        agentKey: agent?.key,
        customVoiceSettings: voiceSettings
      });

      if (voiceResult && voiceResult.url) {
        // 4. Send as voice note
        if (!await isAIReplyStillAllowed({
          chatId,
          conversationId: fresh?.id || incomingFormattedMessage?.conversationId,
          session,
        })) {
          console.log(`[WHATSAPP_AI] Reply cancelled before audio send for ${chatId}: AI disabled.`);
          return null;
        }
        sent = await sendAudio(sock, chatId, voiceResult.filePath, true, 'audio/ogg; codecs=opus', { beforeSend });
        mediaPath = voiceResult.url;
        mediaType = 'audio';
        mimeType = 'audio/ogg; codecs=opus';
      } else {
        throw new Error('Audio generation failed to return a URL.');
      }
    } catch (voiceErr) {
      if (voiceErr?.code === 'API_PLATFORM_KEY_REQUIRED' || voiceErr?.requiresApiKey) {
        console.warn(`[WHATSAPP_AI] Voice disabled (API Platform key required) for ${chatId}: ${voiceErr.message}`);
        (session.io || global.io)?.emit('ai_error', {
          chatId,
          sessionId: session?.sessionId || DEFAULT_SESSION,
          companyId,
          errorCode: 'API_PLATFORM_KEY_REQUIRED',
          requiresApiKey: true,
          error: voiceErr.message,
        });
        return null;
      }
      console.error('[WHATSAPP_AI] Voice pipeline failed, falling back to text. Error:', voiceErr.message);
      // Fallback: send text
      if (!await isAIReplyStillAllowed({
        chatId,
        conversationId: fresh?.id || incomingFormattedMessage?.conversationId,
        session,
      })) {
        console.log(`[WHATSAPP_AI] Reply cancelled before fallback send for ${chatId}: AI disabled.`);
        return null;
      }
      await sock.presenceSubscribe(chatId).catch(() => {});
      await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
      await sleep(typingDelayMs || 1500);
      if (!await isAIReplyStillAllowed({
        chatId,
        conversationId: fresh?.id || incomingFormattedMessage?.conversationId,
        session,
      })) {
        console.log(`[WHATSAPP_AI] Reply cancelled after fallback typing for ${chatId}: AI disabled.`);
        return null;
      }
      sent = await sendMessage(sock, chatId, safeResponse, { beforeSend });
    } finally {
      await sock.sendPresenceUpdate('paused', chatId).catch(() => {});
    }
  } else {
    // Normal text path
    if (responseDelayMs > 0) {
      await sleep(responseDelayMs);
    }
    if (inFlightRecord?.abort) {
      console.log(`[WHATSAPP_AI] [SMART-CANCEL] Reply cancelled after thinking delay for ${chatId}: newer message arrived.`);
      return null;
    }
    try {
      await sock.presenceSubscribe(chatId).catch(() => {});
      await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
      await sleep(typingDelayMs);
      await sock.sendPresenceUpdate('paused', chatId).catch(() => {});
    } catch (presenceError) {
      console.warn('[WHATSAPP] Humanized typing presence failed:', presenceError?.message || presenceError);
    }
    if (inFlightRecord?.abort) {
      console.log(`[WHATSAPP_AI] [SMART-CANCEL] Reply cancelled after typing delay for ${chatId}: newer message arrived.`);
      return null;
    }
    if (!await isAIReplyStillAllowed({
      chatId,
      conversationId: fresh?.id || incomingFormattedMessage?.conversationId,
      session,
    })) {
      console.log(`[WHATSAPP_AI] Reply cancelled before text send for ${chatId}: AI disabled.`);
      return null;
    }
    sent = await sendMessage(sock, chatId, safeResponse, { beforeSend });
  }

  const persisted = await enterpriseMessageService.persistInboundMessage({
    companyId,
    externalMessageId: sent?.key?.id || null,
    fromMe: true,
    mediaPath,
    mediaType,
    mimeType,
    name: session?.phone || 'AI',
    origin: 'ai',
    phone: normalizePhone(chatId),
    sender: 'ai',
    sessionId: session?.sessionId || DEFAULT_SESSION,
    status: 'sent',
    text: responseText,
    timestamp: new Date().toISOString(),
    type: mediaType,
    conversationId: fresh?.id || incomingFormattedMessage?.conversationId || null,
  });

  const savedOutgoingMessage = persisted?.message || null;

  console.log(`[TEMP_LOG] message.sent - CONVERSATION_ID: "${savedOutgoingMessage?.conversationId || persisted?.conversation?.id || ''}", PHONE: "${normalizePhone(chatId)}", REMOTE_JID: "${chatId}", SESSION_ID: "${session?.sessionId || ''}", MESSAGE_ID: "${savedOutgoingMessage?.id || ''}", SOURCE: "ai_reply"`);

  if (!savedOutgoingMessage?.id) {
    console.error('ERRO: mensagem sem ID');
    return null;
  }

  if (sent?.key?.id && savedOutgoingMessage.id) {
    try {
      const messageAckPipeline = require('../../messageAckPipeline');
      // Create the pending ACK entry first so that any immediate baileys update finds it
      messageAckPipeline.transitionAck(sent.key.id, messageAckPipeline.ACK_STATES.PENDING, {
        chatId: normalizePhone(chatId),
        sessionId: session?.sessionId || DEFAULT_SESSION,
        companyId,
      });
      // Then register the DB mapping
      messageAckPipeline.registerDbMapping(sent.key.id, savedOutgoingMessage.id);
    } catch (err) {
      console.warn('[WHATSAPP_AI] Failed to register ACK mapping:', err?.message || err);
    }
  }

  const outgoingMessage = {
    chatId,
    conversationId: savedOutgoingMessage.conversationId || persisted?.conversation?.id || null,
    content: responseText,
    fromMe: true,
    id: savedOutgoingMessage.id || sent?.key?.id || `ai-${Date.now()}`,
    status: savedOutgoingMessage.status || 'sent',
    text: responseText,
    timestamp: savedOutgoingMessage.timestamp || savedOutgoingMessage.createdAt || Date.now(),
    type: mediaType,
    url: mediaPath,
  };

  addMessageToRealtimeStore(session, outgoingMessage);
  enterpriseRealtimeService.emitNewMessage(session.io || global.io, outgoingMessage);
  (session.io || global.io)?.emit('ai_response', {
    ...outgoingMessage,
    confidence: aiResult?.confidence,
    response: responseText,
    content: responseText,
    isAI: true,
    sessionId: session?.sessionId || DEFAULT_SESSION,
    phone: normalizePhone(chatId),
    aiProvider: aiResult?.provider,
    aiModel: aiResult?.model,
    aiAgentName: aiResult?.agentName || agent?.name || chat.assignedTo || 'Atendente',
    aiResponseTimeMs: aiResult?.responseTimeMs,
    aiPromptTokens: aiResult?.promptTokens,
    aiCompletionTokens: aiResult?.completionTokens,
    aiTotalTokens: aiResult?.totalTokens,
  });

  // Log RESPONSE_SENT step
  try {
    await MessageAuditService.logStep({
      messageId: outgoingMessage.id,
      conversationId: outgoingMessage.conversationId,
      phone: normalizePhone(chatId),
      step: 'RESPONSE_SENT',
      status: 'success',
      details: {
        response: safeResponse,
        originalMessageId: incomingFormattedMessage?.id || null,
        agentName: agent?.name || 'unknown'
      }
    });
  } catch (err) {
    console.error('[WHATSAPP] Failed to log RESPONSE_SENT:', err);
  }

  // --- ACIONAMENTO DA MEMÓRIA EM GRAFO EVOLUTIVA (APRENDIZADO CONTÍNUO) ---
  if (aiResult?.response && safeResponse) {
    try {
      await agentMemoryGraphService.learnFromInteraction({
        agentKey: agent?.key || agent?.name || 'Atendente',
        companyId,
        contact: {
          phone: normalizePhone(chatId),
          name: chat?.name || contact?.name || '',
          conversationId: session?.sessionId || 'main'
        },
        message: String(incomingFormattedMessage?.text || incomingFormattedMessage?.body || ''),
        reply: safeResponse,
      });
      console.log(`[WHATSAPP_AI] Graph Memory updated successfully for ${chatId}`);
    } catch (graphErr) {
      console.error('[WHATSAPP_AI] Graph Memory learn failed:', graphErr.message);
    }

    require('../../storePersonalityEngine')
      .evolveStorePersonalityFromTurn({
        companyId,
        sessionId: session?.sessionId || DEFAULT_SESSION,
        customerMessage: messageText,
        replyText: safeResponse,
      })
      .catch(() => {});
  }

  // Disparar resposta rápida associada (se a IA pediu)
  async function enqueueAiQuickReply() {
  if (aiResult?.analysis?.trigger_quick_reply) {
    try {
      const qrId = aiResult.analysis.trigger_quick_reply;
      console.log(`[WHATSAPP_AI] AI requested quick reply: ${qrId} for chat: ${chatId}`);
      const quickReplyService = require('../../quickReplyService');
      const outboundQueueService = require('../../outboundQueueService');
      const flowTrackerService = require('../../flowTrackerService');

      const allReplies = await quickReplyService.listQuickReplies({ companyId: session.companyId });
      const flow = allReplies.find((item) => 
        String(item.id) === String(qrId) || 
        String(item.title || item.label || item.cmd || item.text || '').toLowerCase() === String(qrId).toLowerCase()
      );

      if (flow) {
        let rawSteps = [];
        if (Array.isArray(flow.steps) && flow.steps.length > 0) {
          rawSteps = flow.steps;
        } else if (Array.isArray(flow.items) && flow.items.length > 0) {
          rawSteps = flow.items;
        } else {
          rawSteps = [{
            type: flow.mediaType || (flow.mediaUrl ? 'image' : 'text'),
            value: flow.mediaUrl || flow.fileUrl || flow.text || '',
            caption: flow.text || '',
            filename: flow.filename || flow.fileName,
            delayMs: 1000,
          }];
        }

        let validSteps = rawSteps.filter((step) => {
          const isText = step.type === 'text' || (!step.type && !step.mediaUrl && !step.fileUrl);
          const mediaPath = !isText ? (step.value || step.mediaUrl || step.fileUrl) : undefined;
          return isText || Boolean(mediaPath);
        });

        if (validSteps.length > 0) {
          const totalSteps = validSteps.length;
          const aiFlowConversationId = fresh?.id || incomingFormattedMessage?.conversationId || null;
          const aiFlowRunId = `ai-${flow.id}-${Date.now()}`;
          flowTrackerService.startFlow({
            chatId: normalizePhone(chatId),
            sessionId: session?.sessionId || 'main',
            flowName: flow.title || flow.label || flow.cmd || 'Resposta Rápida Automática',
            totalSteps,
            companyId,
            conversationId: aiFlowConversationId,
            flowRunId: aiFlowRunId,
            nextSendAt: Date.now() + Number(validSteps[0].delayMs || validSteps[0].delay || 1500),
            stepDelaySeconds: Math.round(Number(validSteps[0].delayMs || validSteps[0].delay || 1500) / 1000),
          });

          let cumulativeDelayMs = 0;
          const now = Date.now();
          for (let index = 0; index < validSteps.length; index++) {
            const step = validSteps[index];
            const stepDelay = Number(step.delayMs || step.delay || 1500);
            cumulativeDelayMs += stepDelay;
            const scheduledTime = new Date(now + cumulativeDelayMs).toISOString();

            const isText = step.type === 'text' || (!step.type && !step.mediaUrl && !step.fileUrl);
            const mediaPath = !isText ? (step.value || step.mediaUrl || step.fileUrl) : undefined;
            const textContent = isText ? (step.value || step.text || '') : (step.caption || step.text || '');

            const itemPayload = {
              phone: normalizePhone(chatId),
              sessionId: session?.sessionId || 'main',
              companyId,
              text: textContent,
              mediaType: !isText ? (step.type || 'image') : undefined,
              mediaPath: mediaPath,
              fileName: step.filename || step.fileName,
              nextAttemptAt: scheduledTime,
              metadata: {
                ai_response: true,
                conversationId: aiFlowConversationId,
                flowId: flow.id,
                flowRunId: aiFlowRunId,
                stepId: step.id || `step_${index + 1}`,
                currentStep: index + 1,
                totalSteps,
                stepDelayMs: stepDelay,
                isFlowStep: true,
                source: 'ai_auto_trigger',
                typingMs: Math.min(stepDelay, 2000),
              },
              actions: step.actions,
            };

            await outboundQueueService.enqueue(itemPayload);
          }
          console.log(`[WHATSAPP_AI] Quick reply ${qrId} successfully enqueued (${validSteps.length} steps)`);
        }
      } else {
        console.warn(`[WHATSAPP_AI] Quick reply requested by AI not found: ${qrId}`);
      }
    } catch (err) {
      console.error('[WHATSAPP_AI] Failed to execute auto quick reply from AI:', err);
    }
  }
  }

  await enqueueAiQuickReply();

  if (shouldEmitMetricsForMessage({ savedMessage: savedOutgoingMessage, session })) {
    emitRealtimeMetrics(session.io || global.io, store);
  }

  return outgoingMessage;
}

function shouldRefreshSummary(messageHistory = []) {
  return messageHistory.length > 0 && messageHistory.length % 5 === 0;
}

// --- Main factory: createStableSession ------------------------------------

async function createStableSession({
  displayName,
  generation = 0,
  io,
  onConnectionUpdate = async () => {},
  onIncomingMessage = async () => {},
  onMessageUpdate = async () => {},
  onQrGenerated = () => {},
  onReconnectRequested = async () => {},
  onSessionConnected = async () => {},
  sessionName = DEFAULT_SESSION,
} = {}) {
  ensureEnterpriseQueues();

  const { normalizedSessionName, sessionPath } = await ensureSessionPath(sessionName);
  const existingSession = activeSessions[normalizedSessionName];

  if (existingSession && !existingSession.isDisposed && !existingSession.isClosing) {
    // eslint-disable-next-line no-console
    console.log('Sessao ja existe:', normalizedSessionName);
    return existingSession;
  }

  const historyOwner = await require('../historySync').historySync.repository.owner(normalizedSessionName);

  // CRITICAL: If there's a stale entry (disposed/closing), clean it up first
  if (existingSession) {
    try {
      existingSession.sock?.ev?.removeAllListeners?.();
      existingSession.sock?.end?.(undefined);
    } catch { /* ignore cleanup errors */ }
    delete activeSessions[normalizedSessionName];
  }

  const { applyBaileysRuntimePatches } = require('./baileysRuntimePatch');
  await applyBaileysRuntimePatches();

  const baileys = await import('@whiskeysockets/baileys');
  const makeWASocket = baileys.default || baileys;
  const fetchLatestWaWebVersion = baileys.fetchLatestWaWebVersion;
  const useMultiFileAuthState = baileys.useMultiFileAuthState;

  // Self-healing: Purge only truly empty (0-byte) or anomalous (>5MB) session files,
  // preserving valid Signal ratchet session keys which naturally grow to 15KB-300KB
  try {
    const sessionFiles = await fs.readdir(sessionPath);
    for (const file of sessionFiles) {
      if (file.startsWith('session-') && file.endsWith('.json')) {
        const filePath = path.join(sessionPath, file);
        const fileStat = await fs.stat(filePath).catch(() => null);
        if (fileStat && fileStat.size === 0) {
          console.warn(`[WHATSAPP-STABLE-CONN] Purging empty corrupted session file: ${file}`);
          await fs.unlink(filePath).catch(() => {});
        } else if (fileStat && fileStat.size > 5_000_000) {
          console.warn(`[WHATSAPP-STABLE-CONN] Purging anomalous >5MB session file: ${file} (${fileStat.size} bytes)`);
          await fs.unlink(filePath).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn(`[WHATSAPP-STABLE-CONN] Non-fatal error during session files sanity check:`, err?.message);
  }

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestWaWebVersion();

  let baileysLogger;
  if (process.env.DEBUG_WHATSAPP === 'true') {
    try {
      const logDir = path.join(__dirname, '..', '..', '..', 'logs');
      await fs.mkdir(logDir, { recursive: true });
      baileysLogger = pino(
        { level: 'debug' },
        pino.destination(path.join(logDir, 'whatsapp-debug.log'))
      );
      console.log(`[DEBUG_WHATSAPP] Baileys debug logger initialized at logs/whatsapp-debug.log`);
    } catch (e) {
      console.warn(`[DEBUG_WHATSAPP] Failed to initialize file logger:`, e.message);
      baileysLogger = pino({ level: 'debug' });
    }
  } else {
    baileysLogger = pino({ level: 'silent' });
  }

  const msgRetryCounterCache = new Map();

  const sock = makeWASocket({
    auth: state,
    browser: baileys.Browsers.ubuntu('Chrome'),
    logger: baileysLogger,
    version,
    syncFullHistory: true,
    shouldSyncHistoryMessage: () => true,
    fireInitQueries: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 30000,
    msgRetryCounterCache,
    getMessage: async (key) => {
      if (!key || !key.id) return undefined;
      try {
        const msg = await messageRepository.findByWhatsappMessageId(key.id);
        if (msg) {
          const text = msg.text || msg.content || '';
          return {
            conversation: text
          };
        }
      } catch (err) {
        console.warn(`[WHATSAPP-STABLE-CONN] getMessage error for ${key.id}:`, err?.message);
      }
      return undefined;
    },
  });

  const originalQuery = sock.query;
  sock.query = async (node, timeoutMs) => {
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] Outgoing Query Node:`, JSON.stringify(node));
    }
    try {
      const res = await originalQuery.call(sock, node, timeoutMs);
      if (process.env.DEBUG_WHATSAPP === 'true') {
        console.log(`[DEBUG_WHATSAPP] Query Response Node:`, JSON.stringify(res));
      }
      return res;
    } catch (err) {
      console.error(`[DEBUG_WHATSAPP] Query Error Node id=${node?.attrs?.id || 'unknown'}:`, err?.message || err);
      throw err;
    }
  };

  const originalSend = sock.send;
  sock.send = (node) => {
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] Outgoing Send Node:`, JSON.stringify(node));
    }
    return originalSend.call(sock, node);
  };

  let automationPaused = false;
  try {
    automationPaused = await require('../../../src/data/repositories/sessionRepository')
      .getAutomationPaused(normalizedSessionName, historyOwner);
  } catch (error) {
    console.warn(`[WHATSAPP] Could not read automation pause for ${normalizedSessionName}; defaulting to false:`, error?.message || error);
  }

  const session = {
    automationPaused,
    authState: state,
    displayName: displayName || normalizedSessionName,
    generation: Number(generation || 0),
    io,
    hasEmittedQr: false,
    phone: null,
    qrCode: null,
    recentMessageIds: new Set(),
    recentMessageOrder: [],
    connectionLogs: [],
    sessionId: normalizedSessionName,
    sessionName: displayName || normalizedSessionName,
    sessionPath,
    systemConnected: true,
    heartbeatTimer: null,
    reconnecting: false,
    reconnectRequestCount: 0,
    reconnectRequestPending: false,
    sock,
    status: 'connecting',
    lastConnectionState: null,
    reconnectCooldownTimer: null,
    reconnectRequestTimer: null,
  };

  activeSessions[normalizedSessionName] = session;

  // eslint-disable-next-line no-console
  console.log(`[WHATSAPP] Connecting: ${normalizedSessionName}`);
  pushConnectionLog(session, 'info', 'connecting', 'Session is initializing connection with WhatsApp.');
  logSessionEvent('info', 'connecting', session, {
    phase: 'startup',
  });

  await safeCreateSessionRecord(normalizedSessionName, session.sessionName);
  session.companyId = historyOwner;
  await require('../historySync').historySync.repository.ensure(session.companyId, normalizedSessionName);
  emitSessionStatus(io, session);

  sock.ev.on('creds.update', () => {
    session.lastPingAt = Date.now();
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] creds.update`);
    }
    saveCreds();
  });

  sock.ev.on('presence.update', (presence) => {
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] presence.update:`, JSON.stringify(presence));
    }
  });

  sock.ev.on('connection.update', async (update) => {
    session.lastPingAt = Date.now();
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] connection.update:`, JSON.stringify(update));
    }
    if (session.isDisposed || session.isClosing) {
      console.log(`[WHATSAPP] connection.update ignored: session is disposed or closing (${normalizedSessionName})`);
      return;
    }
    const { connection, lastDisconnect, qr } = update;
    const qrDataUrl = qr ? await toQrDataUrl(qr) : null;
    const connectionChanged = connection && connection !== session.lastConnectionState;

    if (connection) {
      session.lastConnectionState = connection;
    }

    if (connection === 'connecting' && connectionChanged) {
      session.status = 'connecting';
      session.updatedAt = new Date().toISOString();
      pushConnectionLog(session, 'info', 'connecting', 'Attempting to connect to WhatsApp.');
      emitSessionStatus(io, session);
    }

    emitConnectionUpdate(io, {
      connection,
      qr: qrDataUrl,
      hasQr: Boolean(qrDataUrl),
      reasonCode: getConnectionCloseCode(lastDisconnect),
      session: normalizedSessionName,
      sessionId: normalizedSessionName,
      sessionName: session.sessionName,
    });

    if (qrDataUrl) {
      session.status = 'qr_ready';
      session.qrCode = qrDataUrl;
      session.qrGeneratedAt = Date.now();
      session.updatedAt = new Date().toISOString();
      session.hasEmittedQr = true;
      pushConnectionLog(session, 'info', 'qr_ready', 'QR is ready for authentication.');
      safeUpdateSessionStatus(normalizedSessionName, 'qr', null, session.sessionName).catch(() => {});

      // QR timeout guard: if no scan happens within QR_TIMEOUT_MS we close the
      // socket and mark the session as disconnected WITHOUT removing auth state,
      // so a subsequent start reuses the stored credentials.
      if (session.qrTimeoutTimer) {
        clearTimeout(session.qrTimeoutTimer);
      }
      session.qrTimeoutTimer = setTimeout(() => {
        session.qrTimeoutTimer = null;
        if (session.status !== 'qr_ready') {
          return;
        }
        session.status = 'disconnected';
        session.qrCode = null;
        session.hasEmittedQr = false;
        session.updatedAt = new Date().toISOString();
        session.lastError = `QR not scanned within ${QR_TIMEOUT_MS}ms.`;
        pushConnectionLog(session, 'warn', 'qr_timeout', session.lastError);
        logSessionEvent('warn', 'qr_timeout', session, {
          timeoutMs: QR_TIMEOUT_MS,
        });
        // eslint-disable-next-line no-console
        console.warn(
          `[WHATSAPP] QR timeout: ${normalizedSessionName} — closing socket, auth preserved.`
        );
        safeUpdateSessionStatus(normalizedSessionName, 'disconnected', null, session.sessionName).catch(() => {});
        (io || global.io)?.emit('qr_expired', {
          eventAt: Date.now(),
          sessionId: normalizedSessionName,
          sessionName: session.sessionName,
          status: 'disconnected',
          timeoutMs: QR_TIMEOUT_MS,
        });
        emitSessionStatus(io, session);
        try {
          sock.end?.(undefined);
        } catch {
          // ignore socket end failures during QR timeout cleanup
        }
      }, QR_TIMEOUT_MS);
      // eslint-disable-next-line no-console
      console.log(`[WHATSAPP] QR generated: ${normalizedSessionName}`);
      onQrGenerated(qrDataUrl);
      sessionRegistry.setQr(normalizedSessionName, qrDataUrl);
      sessionRegistry.persistSession(normalizedSessionName).catch(() => {});
      (io || global.io)?.emit('session_qr', {
        eventAt: Date.now(),
        name: session.sessionName,
        sessionId: normalizedSessionName,
        status: 'qr',
        type: 'qr',
        qr: qrDataUrl,
        sessionName: session.sessionName,
      });
      (io || global.io)?.emit('qr.update', {
        eventAt: Date.now(),
        sessionId: normalizedSessionName,
        sessionName: session.sessionName,
        status: 'qr',
        qr: qrDataUrl,
      });
      emitSessionStatus(io, session);
    }

    await onConnectionUpdate({
      ...update,
      session,
      sessionId: normalizedSessionName,
      sessionName: normalizedSessionName,
    });

    if (connection === 'open') {
      session.status = 'connected';
      session.updatedAt = new Date().toISOString();
      sessionStateService.setWhatsappSession(sessionStateService.DEFAULT_TENANT, {
        connected: true,
        status: 'CONNECTED',
      });
      session.hasEmittedQr = false;
      session.phone = sessionPhoneFromSock(sock);

      // Register session with ZAI Communication Engine / Orchestrator
      try {
        const { orchestrator } = require('../../orchestrator');
        orchestrator.registerConnection(normalizedSessionName, sock, {
          phone: session.phone,
          companyId: session.companyId || 'default',
        });
      } catch (orchErr) {
        console.warn('[ORCHESTRATOR-INTEGRATION] Failed to register connection:', orchErr.message);
      }

      // Silent automatic background synchronization (Catalog, Orders, Billing) via WhatsAppAutoSyncCoordinator
      try {
        const whatsAppAutoSyncCoordinator = require('../sync/WhatsAppAutoSyncCoordinator');
        whatsAppAutoSyncCoordinator.onSessionConnected({
          sessionId: normalizedSessionName,
          companyId: session.companyId || process.env.DEFAULT_COMPANY_ID || 'default',
          sock,
          isDifferentAccount: Boolean(session.isDifferentAccount),
        }).catch((syncErr) => {
          console.warn('[WHATSAPP-AUTO-SYNC] Background auto-sync non-blocking warning:', syncErr?.message || syncErr);
        });
      } catch (syncInitErr) {
        console.warn('[WHATSAPP-AUTO-SYNC] Failed to invoke WhatsAppAutoSyncCoordinator:', syncInitErr?.message || syncInitErr);
      }
      session.qrCode = null;
      session.lastError = null;
      session.reconnecting = false;
      session.reconnectRequestCount = 0;
      session.reconnectRequestPending = false;
      session.connectedAt = Date.now();
      session.lastPingAt = Date.now();
      session.whatsAppName = sock.user?.name || null;
      syncQuickRepliesFromBaileys(normalizedSessionName, session.companyId, { forceResync: false }).catch((qrSyncErr) => {
        console.warn('[WHATSAPP_QUICK_REPLIES] Auto-sync on open warning:', qrSyncErr?.message || qrSyncErr);
      });
      session.hasConflict = false;
      session.isBanned = false;
      session.lastDisconnectCode = null;
      session.lastDisconnectReason = null;
      try {
        const jid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        sock.profilePictureUrl(jid, 'image')
          .then((url) => {
            session.profilePictureUrl = url;
          })
          .catch(() => {});
      } catch (e) {}
      if (session.reconnectCooldownTimer) {
        clearTimeout(session.reconnectCooldownTimer);
        session.reconnectCooldownTimer = null;
      }
      if (session.reconnectRequestTimer) {
        clearTimeout(session.reconnectRequestTimer);
        session.reconnectRequestTimer = null;
      }
      if (session.qrTimeoutTimer) {
        clearTimeout(session.qrTimeoutTimer);
        session.qrTimeoutTimer = null;
      }
      if (connectionChanged) {
        pushConnectionLog(session, 'info', 'connected', 'Session connected successfully.');
        logSessionEvent('info', 'connected', session, {
          phone: session.phone,
        });
      }

      // Detect if a different WhatsApp account was connected to this session
      let isDifferentAccount = false;
      let previousPhone = null;
      try {
        const { pool } = require('../../../src/infrastructure/config/database');
        const sessRow = await pool.query(
          'SELECT phone_number FROM sessions WHERE (session_id = $1 OR session_name = $1) AND company_id = $2',
          [normalizedSessionName, session.companyId || process.env.DEFAULT_COMPANY_ID || 'default']
        );
        previousPhone = sessRow?.rows?.[0]?.phone_number;
        if (previousPhone && session.phone) {
          const cleanPrev = String(previousPhone).replace(/\D/g, '');
          const cleanCurr = String(session.phone).replace(/\D/g, '');
          if (cleanPrev && cleanCurr && cleanPrev !== cleanCurr) {
            isDifferentAccount = true;
            session.isDifferentAccount = true;
          }
        }
      } catch (_) {}

      if (isDifferentAccount) {
        // eslint-disable-next-line no-console
        console.log(`[WHATSAPP] Different WhatsApp connected for session "${normalizedSessionName}": previous=${previousPhone}, new=${session.phone}. Resetting active state.`);
        try {
          const { pool } = require('../../../src/infrastructure/config/database');
          await pool.query(
            `UPDATE conversations SET status = 'archived' WHERE company_id = $1 AND session_id = $2 AND status != 'archived'`,
            [session.companyId || process.env.DEFAULT_COMPANY_ID || 'default', normalizedSessionName]
          );
        } catch (_) {}

        const store = ensureRealtimeStore(session);
        store.chats = Object.create(null);
        store.contacts = Object.create(null);

        try {
          const { clearFastCache } = require('../../../src/infrastructure/cache/fastCache');
          clearFastCache();
        } catch (_) {}

        (io || global.io)?.emit('inbox:refresh', { sessionId: normalizedSessionName, switched: true, phone: session.phone });
        (io || global.io)?.emit('session_switched', { sessionId: normalizedSessionName, previousPhone, phone: session.phone });
      }

      const resolvedWhatsAppName = session.whatsAppName || sock.user?.name || sock.user?.notify || null;
      await safeUpdateSessionStatus(
        normalizedSessionName,
        'connected',
        session.phone,
        session.sessionName,
        resolvedWhatsAppName
      );

      if (connectionChanged) {
        // eslint-disable-next-line no-console
        console.log(`[WHATSAPP] Connected: ${normalizedSessionName}, phone: ${session.phone}, zapName: ${resolvedWhatsAppName}`);
      }

      try {
        const { orchestrator } = require('../../orchestrator');
        orchestrator.registerConnection(normalizedSessionName, sock, {
          phone: session.phone,
          companyId: session.companyId || 'default',
        });
      } catch (orchErr) {
        console.warn('[ORCHESTRATOR] Failed to register Baileys connection:', orchErr.message);
      }

      (io || global.io)?.emit('session_connected', {
        eventAt: Date.now(),
        name: session.sessionName,
        phone: session.phone,
        sessionId: normalizedSessionName,
        status: 'connected',
        type: 'status',
        sessionName: session.sessionName,
        whatsappName: resolvedWhatsAppName,
      });
      (io || global.io)?.emit('whatsapp_connection', {
        connected: true,
        sessionId: normalizedSessionName,
        sessionName: session.sessionName,
        phone: session.phone,
        whatsappName: resolvedWhatsAppName,
      });
      (io || global.io)?.emit('session.connected', {
        eventAt: Date.now(),
        phone: session.phone,
        sessionId: normalizedSessionName,
        sessionName: session.sessionName,
        whatsappName: resolvedWhatsAppName,
        status: 'connected',
      });
      emitSessionStatus(io, session);

      // Sync to SessionRegistry and RuntimeEngine
      sessionRegistry.setConnected(normalizedSessionName, session.phone);
      sessionRegistry.persistSession(normalizedSessionName).catch(() => {});
      runtimeEngine.recordSessionHeartbeat(normalizedSessionName);

      if (session.bufferFlushInterval) {
        clearInterval(session.bufferFlushInterval);
      }
      session.bufferFlushInterval = setInterval(() => {
        if (session.isDisposed || session.isClosing) {
          clearInterval(session.bufferFlushInterval);
          session.bufferFlushInterval = null;
          return;
        }
        try {
          if (sock?.ev?.isBuffering?.()) {
            sock.ev.flush();
          }
        } catch {
          // ignore flush errors
        }
      }, 2500);

      try {
        await loadRealtimeHistory({
          io,
          session,
          sock,
        });
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn(
          `[WHATSAPP] Failed to load realtime history for ${normalizedSessionName}:`,
          error?.message || error
        );
      }

      await onSessionConnected(session);

      // Background catalog sync is coordinated silently via WhatsAppAutoSyncCoordinator (F2.2)

      // Sync Blocklist asynchronously after initial offline sync settles
      if (session.blocklistSyncTimer) {
        clearTimeout(session.blocklistSyncTimer);
      }
      session.blocklistSyncTimer = setTimeout(async () => {
        session.blocklistSyncTimer = null;
        if (session.isDisposed || session.isClosing || session.status !== 'connected') return;
        try {
          if (typeof sock.fetchBlocklist === 'function') {
            const blockedJids = await sock.fetchBlocklist();
            const blockedPhones = (blockedJids || [])
              .map((jid) => String(jid).split('@')[0])
              .filter(Boolean);

            const companyId = process.env.DEFAULT_COMPANY_ID || 'default';
            const database = require('../../../src/infrastructure/config/database');
            await database.query(
              `UPDATE leads SET is_blocked = FALSE WHERE company_id = $1 AND is_blocked = TRUE`,
              [companyId]
            );

            if (blockedPhones.length > 0) {
              await database.query(
                `UPDATE leads SET is_blocked = TRUE WHERE phone = ANY($1) AND company_id = $2`,
                [blockedPhones, companyId]
              );
            }

            const conversationRepository = require('../../../src/data/repositories/conversationRepository');
            conversationRepository.invalidateConversationCache(companyId);

            const ioServer = io || global.io;
            if (ioServer) {
              ioServer.emit('conversation:revalidated', { sessionId: normalizedSessionName });
            }
          }
        } catch (blocklistError) {
          console.warn('[BLOCKLIST] Failed to sync blocklist on connection open:', blocklistError?.message || blocklistError);
        }
      }, 15000);

      return;
    }

    if (connection === 'close') {
      session.status = 'disconnected';
      try {
        const { orchestrator } = require('../../orchestrator');
        orchestrator.handleDisconnection(normalizedSessionName, lastDisconnectReason || 'closed');
      } catch (_) {}
      await require('../../sessionManager').pauseSessionAutomations(session);
      try {
        const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
        const conversationRepository = require('../../../src/data/repositories/conversationRepository');
        conversationRepository.invalidateConversationCache(companyId);
      } catch (_) {}
      try {
        const whatsAppAutoSyncCoordinator = require('../sync/WhatsAppAutoSyncCoordinator');
        whatsAppAutoSyncCoordinator.onSessionDisconnected(normalizedSessionName);
      } catch (_) {}
      if (session.bufferFlushInterval) {
        clearInterval(session.bufferFlushInterval);
        session.bufferFlushInterval = null;
      }
      if (session.catalogSyncTimer) {
        clearTimeout(session.catalogSyncTimer);
        session.catalogSyncTimer = null;
      }
      if (session.webCatalogTimer) {
        clearTimeout(session.webCatalogTimer);
        session.webCatalogTimer = null;
      }
      // Only set global tenant status to DISCONNECTED if no other session is connected
      const anyConnected = Object.values(activeSessions).some(
        (s) => s && s.sessionName !== session.sessionName && (s.status === 'connected' || s.connected === true)
      );
      if (!anyConnected) {
        sessionStateService.setWhatsappSession(sessionStateService.DEFAULT_TENANT, {
          connected: false,
          status: 'DISCONNECTED',
        });
      }
      if (session.heartbeatTimer) {
        clearInterval(session.heartbeatTimer);
        session.heartbeatTimer = null;
      }
      if (session.qrTimeoutTimer) {
        clearTimeout(session.qrTimeoutTimer);
        session.qrTimeoutTimer = null;
      }
      if (session.reconnectCooldownTimer) {
        clearTimeout(session.reconnectCooldownTimer);
        session.reconnectCooldownTimer = null;
      }
      if (session.reconnectRequestTimer) {
        clearTimeout(session.reconnectRequestTimer);
        session.reconnectRequestTimer = null;
      }

      session.hasEmittedQr = false;
      session.qrCode = null;
      const closeCode = getConnectionCloseCode(lastDisconnect);
      const terminalDisconnect = isTerminalDisconnect(lastDisconnect);
      let willReconnect = !session.isClosing && !session.isDisposed && shouldReconnect(lastDisconnect);

      session.lastDisconnectCode = closeCode;
      session.lastDisconnectReason = lastDisconnect?.error?.message || lastDisconnect?.error || null;
      if (closeCode === 409) {
        session.hasConflict = true;
      }
      if (closeCode === 401) {
        session.isLoggedOut = true;
        session.isBanned = false;
      } else if (closeCode === 403) {
        session.isBanned = true;
        session.isLoggedOut = false;
      }

      if (willReconnect) {
        if (session.reconnecting) {
          // eslint-disable-next-line no-console
          console.log(`[WHATSAPP] Reconnect already in progress for ${normalizedSessionName}, ignoring duplicate close event.`);
          return;
        }

        session.reconnecting = true;
        if (session.reconnectCooldownTimer) {
          clearTimeout(session.reconnectCooldownTimer);
        }
        // Cooldown: prevent another close event from triggering a second reconnect.
        // Window matches the computed backoff so the flag is only cleared AFTER the
        // reconnect attempt has had time to complete.
        const cooldownMs = computeReconnectDelay(session.reconnectRequestCount) + 5000;
        session.reconnectCooldownTimer = setTimeout(() => {
          session.reconnectCooldownTimer = null;
          session.reconnecting = false;
        }, cooldownMs);

        session.reconnectRequestCount = Number(session.reconnectRequestCount || 0) + 1;

        if (session.reconnectRequestCount > MAX_RECONNECT_REQUESTS) {
          willReconnect = false;
          session.status = 'disconnected';
          session.lastError = `Reconnect limit reached (${MAX_RECONNECT_REQUESTS}).`;
          pushConnectionLog(session, 'error', 'reconnect_limit_reached', session.lastError);
          logSessionEvent('warn', 'reconnect_limit_reached', session, {
            closeCode,
            maxReconnectRequests: MAX_RECONNECT_REQUESTS,
            reconnectRequestCount: session.reconnectRequestCount,
          });
        }
      }

      if (willReconnect) {
        session.status = 'connecting';
        session.updatedAt = new Date().toISOString();
        session.lastError = `Connection closed (${closeCode || 'unknown'}), retry scheduled.`;
        pushConnectionLog(session, 'error', 'error', session.lastError);
        logSessionEvent('warn', 'reconnect_scheduled', session, {
          closeCode,
          reason: session.lastError,
        });
      } else {
        session.status = 'disconnected';
        session.updatedAt = new Date().toISOString();
        session.lastError = terminalDisconnect
          ? 'WhatsApp session logged out.'
          : 'Connection closed by runtime.';
        pushConnectionLog(
          session,
          terminalDisconnect ? 'info' : 'warn',
          'disconnected',
          session.lastError
        );
        logSessionEvent(
          terminalDisconnect ? 'info' : 'warn',
          'disconnected',
          session,
          {
            closeCode,
            reason: session.lastError,
          }
        );
      }

      await safeUpdateSessionStatus(
        normalizedSessionName,
        willReconnect ? 'connecting' : 'disconnected',
        session.phone,
        session.sessionName
      );

      // eslint-disable-next-line no-console
      console.log(
        `[WHATSAPP] Disconnected: ${normalizedSessionName}, code: ${closeCode}, willReconnect: ${willReconnect}`
      );

      (io || global.io)?.emit('session_disconnected', {
        eventAt: Date.now(),
        name: session.sessionName,
        sessionId: normalizedSessionName,
        status: 'disconnected',
        type: 'status',
        sessionName: session.sessionName,
      });
      (io || global.io)?.emit('whatsapp_connection', {
        connected: false,
        sessionId: normalizedSessionName,
        sessionName: session.sessionName,
      });
      (io || global.io)?.emit('session.disconnected', {
        eventAt: Date.now(),
        sessionId: normalizedSessionName,
        sessionName: session.sessionName,
        status: 'disconnected',
      });
      emitSessionStatus(io, session);

      // Sync to SessionRegistry and RuntimeEngine
      if (willReconnect) {
        sessionRegistry.set(normalizedSessionName, {
          connected: false,
          phone: session.phone,
          qrCode: null,
          status: 'connecting',
        });
        runtimeEngine.incrementReconnectCounter(normalizedSessionName);
      } else {
        sessionRegistry.setDisconnected(normalizedSessionName, terminalDisconnect ? 'logged_out' : 'closed');
      }
      sessionRegistry.persistSession(normalizedSessionName).catch(() => {});

      if (willReconnect) {
        if (session.reconnectRequestPending) {
          return;
        }

        session.reconnectRequestPending = true;
        const reconnectDelayMs = computeReconnectDelay(session.reconnectRequestCount);
        logSessionEvent('info', 'reconnect_delay', session, {
          attempt: session.reconnectRequestCount,
          delayMs: reconnectDelayMs,
          closeCode,
        });
        onReconnectRequested(normalizedSessionName, { closeCode, generation: session.generation })
          .catch((error) => {
            logSessionEvent('error', 'reconnect_failed', session, {
              attempt: session.reconnectRequestCount,
              closeCode,
              error: error?.message || String(error),
            });
            // eslint-disable-next-line no-console
            console.error(
              `[WHATSAPP] Session ${normalizedSessionName} reconnect failed:`,
              error?.message || error
            );
          });
      } else if (terminalDisconnect || !willReconnect) {
        session.isDisposed = true;
        session.isClosing = true;
        delete activeSessions[normalizedSessionName];

        try {
          const whatsAppAutoSyncCoordinator = require('../sync/WhatsAppAutoSyncCoordinator');
          whatsAppAutoSyncCoordinator.onSessionDisconnected(normalizedSessionName);
        } catch (_) {}
        if (session.bufferFlushInterval) {
          clearInterval(session.bufferFlushInterval);
          session.bufferFlushInterval = null;
        }
        if (session.catalogSyncTimer) {
          clearTimeout(session.catalogSyncTimer);
          session.catalogSyncTimer = null;
        }
        if (session.webCatalogTimer) {
          clearTimeout(session.webCatalogTimer);
          session.webCatalogTimer = null;
        }
        if (session.blocklistSyncTimer) {
          clearTimeout(session.blocklistSyncTimer);
          session.blocklistSyncTimer = null;
        }
        if (session.qrTimeoutTimer) {
          clearTimeout(session.qrTimeoutTimer);
          session.qrTimeoutTimer = null;
        }
        if (session.reconnectCooldownTimer) {
          clearTimeout(session.reconnectCooldownTimer);
          session.reconnectCooldownTimer = null;
        }

        try {
          sock?.ev?.removeAllListeners?.();
        } catch {}
        try {
          sock?.ws?.removeAllListeners?.();
        } catch {}
        try {
          sock?.ws?.close?.();
        } catch {}
        try {
          sock?.end?.(undefined);
        } catch {}

        if (closeCode === 401) {
          // loggedOut / invalid session — clear stale auth so next connect gets a fresh QR
          // eslint-disable-next-line no-console
          console.log(`[WHATSAPP] Logged out: ${normalizedSessionName} — clearing auth state`);
          try {
            await fs.rm(sessionPath, { force: true, recursive: true });
          } catch (rmErr) {
            // eslint-disable-next-line no-console
            console.warn(
              `[WHATSAPP] Could not clear auth state for ${normalizedSessionName}:`,
              rmErr.message
            );
          }
        } else {
          console.log(`[WHATSAPP] Terminal/unreconnected disconnect (${closeCode}) for ${normalizedSessionName} — keeping credentials`);
        }

        safeUpdateSessionStatus(
          normalizedSessionName,
          'disconnected',
          session.phone,
          session.sessionName,
          session.whatsappName
        ).catch(() => {});

        if (terminalDisconnect) {
          (io || global.io)?.emit('session_logged_out', {
            name: session.sessionName,
            sessionId: normalizedSessionName,
            sessionName: session.sessionName,
          });
        }
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // Reuse the session-scoped realtime store for human-takeover updates.
    // Keeping this local avoids relying on an out-of-scope `store` variable
    // when Baileys echoes an outgoing message back through messages.upsert.
    const store = ensureRealtimeStore(session);
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] messages.upsert: messagesCount=${messages?.length || 0}, type=${type}`);
      for (const m of messages || []) {
        console.log(`[DEBUG_WHATSAPP]   m: ${m?.key?.id} -> JID=${m?.key?.remoteJid}, fromMe=${m?.key?.fromMe}`);
      }
    }
    const upsertCompanyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    for (const msgItem of messages || []) {
      for (const [lidJid, pnJid] of extractMessageLidPairs(msgItem)) {
        lidMapper.saveMapping(lidJid, pnJid, upsertCompanyId).catch(() => {});
      }
    }
    const batchCount = Array.isArray(messages) ? messages.length : 0;

    if (batchCount > 0) {
      // eslint-disable-next-line no-console
      console.log(
        `[WHATSAPP] messages.upsert session=${normalizedSessionName} count=${batchCount} type=${type || 'unknown'}`
      );
      runtimeEngine.incrementMessageCounter(batchCount);
    }

    if (type === 'append') {
      const hSync = require('../historySync').historySync;
      await hSync.receive(normalizedSessionName, messages || [])
        .then(async () => {
          try {
            await hSync.process(session.companyId || 'default', normalizedSessionName, { fastAppendOnly: true });
            const activeIo = io || session.io || global.io;
            if (activeIo) {
              activeIo.emit('conversation:update', { sessionId: normalizedSessionName });
              activeIo.emit('conversation_updated', { sessionId: normalizedSessionName });
              activeIo.emit('chats:loaded', { sessionId: normalizedSessionName });
              activeIo.emit('chats_loaded', { sessionId: normalizedSessionName });
            }
          } catch (_) {}
        })
        .catch(() => pushConnectionLog(session, 'error', 'history_sync', 'Falha ao guardar histórico recebido.'));
      return;
    }
    if (type !== 'notify' && type !== 'append') {
      return;
    }

    for (const incomingMessage of messages || []) {
      const remoteJid = incomingMessage?.key?.remoteJid || '';
      const messageId = incomingMessage?.key?.id || null;
      const dedupeKey = buildRealtimeDeduplicationKey(incomingMessage, remoteJid);
      const fromMe = Boolean(incomingMessage?.key?.fromMe);
      const normalizedIncomingContent = unwrapMessageContent(incomingMessage?.message || {});
      const protocolMessage = normalizedIncomingContent?.protocolMessage || null;
      const protocolMessageType = Number(protocolMessage?.type);
      const queueName = fromMe
        ? enterpriseQueueService.QUEUE_NAMES.outboundMessages
        : enterpriseQueueService.QUEUE_NAMES.inboundMessages;

      if (!isValidRealtimeChatId(remoteJid) || remoteJid.endsWith('@newsletter')) {
        continue;
      }

      if (!incomingMessage?.message) {
        continue;
      }

      if (protocolMessage && protocolMessageType === 0) {
        const deletedWhatsappMessageId =
          protocolMessage?.key?.id || messageId;
        let deletedMessageId = deletedWhatsappMessageId;
        let deletedConversationId = null;

        try {
          const persistedMessage = await messageRepository.findByWhatsappMessageId(deletedWhatsappMessageId);
          if (persistedMessage?.id) {
            deletedMessageId = String(persistedMessage.id);
            deletedConversationId = persistedMessage.conversationId || null;
            await messageRepository.deleteById(persistedMessage.id);
          }
        } catch (deleteSyncError) {
          console.error('[WHATSAPP] Failed to synchronize revoked message:', deleteSyncError?.message || deleteSyncError);
        }

        (io || global.io)?.emit('message_deleted', {
          id: deletedMessageId,
          messageId: deletedMessageId,
          conversationId: deletedConversationId,
          whatsappMessageId: deletedWhatsappMessageId,
        });
        continue;
      }

      // Delivery history, key distribution and other protocol envelopes are
      // state events, not chat messages. Persisting them created empty media.
      if (protocolMessage) {
        console.log(
          '[WHATSAPP] protocol event ignored session=' + normalizedSessionName +
          ' chat=' + remoteJid +
          ' id=' + (messageId || 'n/a') +
          ' type=' + (Number.isFinite(protocolMessageType) ? protocolMessageType : 'unknown')
        );
        continue;
      }

      if (session.systemConnected === false && !sock?.user?.id) {
        continue;
      }

      if (!shouldProcessGlobalMessageId(messageId)) {
        continue;
      }

      if (!shouldProcessRealtimeMessage(session, dedupeKey)) {
        continue;
      }

      const ownSessionPhone = normalizePhone(session?.phone || sock?.user?.id || '');
      const remotePhone = normalizePhone(remoteJid || '');
      if (ownSessionPhone && remotePhone === ownSessionPhone) {
        console.warn(`[WHATSAPP] self-chat ignored session=${normalizedSessionName} chat=${remoteJid} id=${messageId || 'n/a'} fromMe=${fromMe}`);
        continue;
      }

      // Log RECEIVED_FROM_BAILEYS step
      try {
        await MessageAuditService.logStep({
          messageId: messageId,
          conversationId: null,
          phone: remoteJid ? String(remoteJid).split('@')[0] : null,
          step: 'RECEIVED_FROM_BAILEYS',
          status: 'success',
          details: { sessionId: normalizedSessionName, fromMe }
        });
      } catch (err) {
        console.error('[WHATSAPP] Failed to log RECEIVED_FROM_BAILEYS:', err);
      }

      // eslint-disable-next-line no-console
      console.log(
        `[WHATSAPP] message.received session=${normalizedSessionName} chat=${remoteJid} id=${messageId || 'n/a'} fromMe=${fromMe}`
      );

      try {
        const text = extractMessageText(incomingMessage);
        const { mediaType } = getMediaDescriptor(incomingMessage.message);
        let desc = text || '';
        if (mediaType) {
          const typeLabel = mediaType === 'audio' ? 'Áudio' : mediaType === 'image' ? 'Imagem' : mediaType === 'video' ? 'Vídeo' : 'Arquivo';
          desc = `[${typeLabel}]${text ? ' ' + text : ''}`;
        }
        if (!desc.trim()) {
          desc = '[Mensagem]';
        }
        const cleanedPhone = String(remoteJid).split('@')[0];
        if (fromMe) {
          pushConnectionLog(session, 'info', 'message_sent', `Mensagem enviada para ${cleanedPhone}: ${desc.slice(0, 80)}`);
        } else {
          pushConnectionLog(session, 'info', 'message_received', `Mensagem recebida de ${incomingMessage.pushName || cleanedPhone}: ${desc.slice(0, 80)}`);
        }
      } catch (logErr) {
        console.error('[WHATSAPP] Failed to push message connection log:', logErr);
      }

      // Intercept incoming WhatsApp Commerce cart/order messages
      if (!fromMe && normalizedIncomingContent?.orderMessage) {
        try {
          const cartOrderListener = require('../../commerce/CartOrderListener');
          cartOrderListener.handleIncomingOrder(sock, incomingMessage, {
            companyId: session.companyId || process.env.DEFAULT_COMPANY_ID || 'default',
            sessionId: normalizedSessionName,
          }).catch(err => console.error('[COMMERCE] CartOrderListener error:', err.message));
        } catch (commerceErr) {
          console.error('[COMMERCE] Failed to load CartOrderListener:', commerceErr.message);
        }
      }

      if (type === 'notify') {
        await enterpriseQueueService.enqueue(
          queueName,
          {
            chatId: remoteJid,
            fromMe,
            messageId,
            sessionId: normalizedSessionName,
            timestamp: Date.now(),
          },
          {
            attempts: 5,
            backoffMs: 500,
          }
        );
      }

      const inboundDebugPayload = buildInboundDebugPayload(incomingMessage);

      let result = null;

      let isDuplicateOutgoing = false;
      if (fromMe) {
        // This is an outbound message sent from Baileys
        // Transition state to SENT
        const existingAck = messageAckPipeline.getAckState(messageId);
        let dbId = existingAck?.dbMessageId;
        const isInFlightSystem = typeof isPendingSystemOutbound === 'function' && isPendingSystemOutbound(remoteJid);
        const isSystemSent = Boolean(existingAck) || (global.systemSentMessageIds && global.systemSentMessageIds.has(messageId))
          || require('../../outboundQueueService').wasSentBySystem?.(messageId) === true
          || isInFlightSystem;

        if (!existingAck) {
          // Check if message was already created in DB by our API (e.g. before worker reload or concurrent thread)
          let existingDbMsg = null;
          try {
            existingDbMsg = await messageRepository.findByWhatsappMessageId(messageId);
          } catch (_) {}

          if (existingDbMsg) {
            dbId = existingDbMsg.id;
            messageAckPipeline.registerDbMapping(messageId, dbId);
            isDuplicateOutgoing = true;
            try {
              const dbConversation = await conversationRepository.getConversationById(existingDbMsg.conversationId);
              result = {
                message: existingDbMsg,
                conversation: dbConversation,
              };
            } catch (_) {}
          } else if (isSystemSent) {
            // System outbound echo arrived (often on @lid JID) before persistInboundMessage/registerSystemOutbound completed.
            if (messageId) {
              global.systemSentMessageIds?.add(messageId);
            }
            isDuplicateOutgoing = true;
          } else {
            // If not in memory mapping and not in DB, save to DB
            try {
              result = await persistRealtimeMessage({
                incomingMessage,
                sessionId: normalizedSessionName,
                companyId: session.companyId,
              });
              if (result?.message?.id) {
                dbId = result.message.id;
                messageAckPipeline.registerDbMapping(messageId, dbId);
                if (shouldMarkWhatsappDevice({ isSystemSent, messageTimestampSec: incomingMessage?.messageTimestamp })) {
                  const marked = await messageRepository.markOrigin(dbId, 'whatsapp_device').catch(() => false);
                  if (marked) {
                    result.message.origin = 'whatsapp_device';
                    result.message.message_origin = 'whatsapp_device';
                  }
                }
              }

              // Only trigger human takeover if this message was actually sent manually from phone app
              if (!isSystemSent) {
                const normalizedChatId = normalizePhone(remoteJid);
                const targetConvId = result?.conversation?.id || result?.message?.conversationId || normalizedChatId;
                const humanTimeoutMs = Number(process.env.HUMAN_TAKEOVER_TIMEOUT_MS || 86400000);
                conversationRuntimeService.setHumanTakeover(store, targetConvId, humanTimeoutMs);
                if (result?.conversation?.id) {
                  const aiReactivateAt = new Date(Date.now() + humanTimeoutMs).toISOString();
                  await conversationRepository.updateConversationState(result.conversation.id, {
                    aiEnabled: false,
                    ai_reactivate_at: aiReactivateAt,
                  }).catch(() => {});
                  
                  const payloadUpdate = {
                    ...result.conversation,
                    aiEnabled: false,
                    ai_enabled: false,
                    aiPausedUntil: aiReactivateAt,
                    ai_reactivate_at: aiReactivateAt,
                    aiReactivateAt: aiReactivateAt,
                    humanActive: true,
                  };
                  const sockIo = io || global.io;
                  sockIo?.emit('conversation:update', payloadUpdate);
                  sockIo?.emit('conversation_updated', payloadUpdate);
                }
                try {
                  const experienceEngine = require('../../../src/ai/evolutionary/experienceEngine');
                  const persistedConversationId = result?.conversation?.id || result?.message?.conversationId;
                  const persistedCompanyId = result?.conversation?.company_id || result?.conversation?.companyId;
                  const sessionCompanyId = String(session.companyId || '').trim();
                  if (persistedConversationId && sessionCompanyId
                    && (!persistedCompanyId || String(persistedCompanyId) === sessionCompanyId)) {
                    experienceEngine.registerHumanIntervention({
                      conversationId: persistedConversationId,
                      companyId: sessionCompanyId,
                      sessionId: normalizedSessionName,
                      humanText: extractMessageText(incomingMessage),
                      reason: 'manual_phone_takeover'
                    }).catch(() => {});
                  } else {
                    console.warn('[WHATSAPP] Manual intervention learning skipped: persisted tenant/session scope is unavailable.');
                  }
                } catch (_) {}
                console.log(`[WHATSAPP] Manual phone message detected for ${normalizedChatId}. Human takeover activated for ${humanTimeoutMs}ms.`);
              } else {
                console.log(`[STABLE-SESSION] fromMe message ${messageId} confirmed as system-sent. Preserving AI enabled.`);
              }
            } catch (error) {
              console.error('[WHATSAPP] outbound realtime persistence/takeover failed:', error?.message || error);
            }
          }
        } else {
          isDuplicateOutgoing = true;
          // If it IS in the memory mapping (sent from our API), result is null.
          // BUT we can load the message from the repository so we can populate `result`
          // and let formatInboundSavedMessage create a correct savedMessage object!
          try {
            if (dbId) {
              const dbMessage = await messageRepository.findById(dbId);
              if (dbMessage) {
                const dbConversation = await conversationRepository.getConversationById(dbMessage.conversationId);
                result = {
                  message: dbMessage,
                  conversation: dbConversation
                };
              }
            }
          } catch (err) {
            console.error('[WHATSAPP] failed to retrieve existing message/conversation:', err?.message || err);
          }
        }

        const normalizedChatId = normalizePhone(remoteJid);
        // Transition the state to SENT and save/emit
        const ackEntry = messageAckPipeline.transitionAck(messageId, messageAckPipeline.ACK_STATES.SENT, {
          chatId: normalizedChatId,
          sessionId: normalizedSessionName,
        });

        // Emit the real-time event to socket
        if (ackEntry) {
          messageAckPipeline.emitAckUpdate(io || global.io, ackEntry);
        }

        // Also emit literal 'message:sent' as requested
        (io || global.io)?.emit('message:sent', {
          id: dbId || messageId,
          chatId: normalizedChatId,
          status: 'sent',
        });

        // If we still don't have a result (e.g. DB fetch failed), fallback mock to prevent skipping realtime store/events
        if (!result) {
          result = {
            message: {
              id: dbId || messageId,
              fromMe: true,
              from: 'agent',
              status: 'sent',
              content: inboundDebugPayload.text,
              text: inboundDebugPayload.text,
              phone: inboundDebugPayload.phone,
              timestamp: inboundDebugPayload.timestamp,
              createdAt: new Date(inboundDebugPayload.timestamp).toISOString(),
            }
          };
        }
      } else {
        try {
          result = await onIncomingMessage({
            incomingMessage,
            session,
            sessionId: normalizedSessionName,
            sock,
          });
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error('[WHATSAPP] inbound persistence pipeline failed:', error?.message || error);
        }

        if (result?.conversation?.id && session.companyId) {
          try {
            const experienceEngine = require('../../../src/ai/evolutionary/experienceEngine');
            experienceEngine.registerCustomerReaction({
              conversationId: result.conversation.id,
              companyId: session.companyId,
              sessionId: normalizedSessionName,
              responseTimeSeconds: 30
            }).catch(() => {});
          } catch (_) {}

          // Intercepta respostas comerciais de aprovação ou cancelamento de orçamentos (Quotes)
          try {
            const commerceQuoteEngine = require('../../commerce/CommerceQuoteEngine');
            const inboundText = extractMessageText(incomingMessage);
            if (inboundText) {
              commerceQuoteEngine.handleInboundClientResponse({
                phone: remotePhone || cleanedPhone,
                text: inboundText,
                companyId: result?.conversation?.company_id || 'default',
                conversationId: result?.conversation?.id,
              }).catch(() => {});
            }
          } catch (_) {}
        }

        if (!result?.message) {
          const fallbackText = extractMessageText(incomingMessage);
          const fallbackDescriptor = getMediaDescriptor(normalizedIncomingContent);
          if (!fallbackText && !fallbackDescriptor.mediaType) {
            console.warn(
              '[WHATSAPP] unsupported empty event ignored session=' + normalizedSessionName +
              ' chat=' + remoteJid +
              ' id=' + (messageId || 'n/a') +
              ' keys=' + (Object.keys(normalizedIncomingContent).join(',') || 'none')
            );
            continue;
          }
          result = await persistInboundMessageFallback(
            normalizedSessionName,
            incomingMessage,
            inboundDebugPayload,
            session.companyId
          );
        }
      }

      const savedMessage = formatInboundSavedMessage(result, inboundDebugPayload);

      if (!savedMessage?.id) {
        // eslint-disable-next-line no-console
        console.error('ERRO: mensagem sem ID');
        continue;
      }

      const realtimeMediaPayload = buildRealtimeMediaPayload({
        messageData: incomingMessage,
        savedMessage,
        sessionId: normalizedSessionName,
      });

      const formattedRealtimeMessage = {
        ...buildRealtimeIncomingMessage(incomingMessage),
        id: savedMessage.id,
        conversationId: savedMessage.conversationId || result?.conversation?.id || null,
      };
      const chatStore = addMessageToRealtimeStore(session, formattedRealtimeMessage);

      const formattedMessage = {
        from: remoteJid,
        id: messageId,
        text: inboundDebugPayload.text === '[media]' ? '' : inboundDebugPayload.text,
        timestamp: inboundDebugPayload.timestamp,
      };

      saveMessage(formattedMessage);

      // eslint-disable-next-line no-console
      console.log(
        `[WHATSAPP] message.saved session=${normalizedSessionName} chat=${remoteJid} id=${savedMessage.id}`
      );
      if (result?.conversation) {
        emitInboundRealtimeMessage(io, savedMessage, result.conversation);
      }

      if (formattedRealtimeMessage?.chatId) {
        const realtimeUrl = realtimeMediaPayload?.url || null;
        const realtimeType = String(realtimeMediaPayload?.type || '').toLowerCase();
        const requiresUrl = ['image', 'video', 'audio', 'file'].includes(realtimeType);

        if (requiresUrl && !realtimeUrl) {
          // eslint-disable-next-line no-console
          console.warn('[WHATSAPP] [REALTIME EVENT] Missing URL for media message, but proceeding to emit event anyway:', formattedRealtimeMessage);
        }

        enterpriseRealtimeService.emitNewMessage(io || global.io, {
          ...formattedRealtimeMessage,
          caption: realtimeMediaPayload?.caption || formattedRealtimeMessage.text || '',
          chatId: formattedRealtimeMessage.chatId,
          conversationId: savedMessage?.conversationId || result?.conversation?.id || null,
          content: formattedRealtimeMessage.text || '',
          phone: inboundDebugPayload.phone,
          url: realtimeUrl,
          sessionId: normalizedSessionName,
          mimeType: realtimeMediaPayload?.mimetype || null,
          filename: realtimeMediaPayload?.fileName || realtimeMediaPayload?.filename || null,
          isAI: Boolean(savedMessage?.isAI || savedMessage?.is_ai || savedMessage?.sender === 'ai'),
          sender: savedMessage?.sender || (formattedRealtimeMessage.fromMe ? 'human' : 'client'),
          origin: savedMessage?.origin || (formattedRealtimeMessage.fromMe ? 'human' : 'client'),
        });
      }

      if (realtimeMediaPayload && !isDuplicateOutgoing) {
        await enterpriseQueueService.enqueue(
          enterpriseQueueService.QUEUE_NAMES.mediaJobs,
          {
            chatId: remoteJid,
            messageId,
            sessionId: normalizedSessionName,
            type: realtimeMediaPayload.type,
          },
          {
            attempts: 5,
            backoffMs: 500,
          }
        );

        // eslint-disable-next-line no-console
        console.log('BAILEYS MEDIA RECEIVED', realtimeMediaPayload);
        (io || global.io)?.emit('new_media', realtimeMediaPayload);

        // Automatic non-blocking client audio transcription (persists to DB + updates Inbox even if AI reply is paused)
        if (!formattedRealtimeMessage.fromMe && String(realtimeMediaPayload?.type || '').toLowerCase() === 'audio' && realtimeMediaPayload?.url && savedMessage?.id) {
          const sttCompanyId = session?.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
          const sttMsgId = savedMessage.id;
          const sttMediaUrl = realtimeMediaPayload.url;
          setImmediate(() => {
            const { transcribeAudio } = require('../../ai.service');
            transcribeAudio({ mediaUrl: sttMediaUrl, companyId: sttCompanyId })
              .then(async (text) => {
                const clean = String(text || '').trim();
                if (!clean) return;
                const updated = await messageRepository.updateMessageAnalysis(
                  sttMsgId,
                  { transcription: clean, transcribedAt: new Date().toISOString() },
                  sttCompanyId
                );
                if (updated) {
                  (io || global.io)?.emit('message:updated', updated);
                }
              })
              .catch((sttErr) => {
                console.warn('[WHATSAPP_STT] Auto transcription warning:', sttErr?.message || sttErr);
              });
          });
        }
      }

      const mediaPayload = await buildMediaEventPayload(incomingMessage, session.companyId);

      if (mediaPayload && !isDuplicateOutgoing) {
        (io || global.io)?.emit('media', mediaPayload);
      } else if (realtimeMediaPayload?.type && !isDuplicateOutgoing) {
        // eslint-disable-next-line no-console
        console.warn(
          `[WHATSAPP] media.error session=${normalizedSessionName} chat=${remoteJid} id=${messageId || 'n/a'} reason=media_url_unavailable`
        );
      }

      if (shouldEmitMetricsForMessage({ savedMessage, session }) && !isDuplicateOutgoing) {
        emitRealtimeMetrics(io, ensureRealtimeStore(session));
      }

      if (!isDuplicateOutgoing && type === 'notify') {
        try {
          await enterpriseQueueService.enqueue(
          enterpriseQueueService.QUEUE_NAMES.aiJobs,
          {
            chatId: formattedRealtimeMessage.chatId,
            messageId,
            sessionId: normalizedSessionName,
          },
          {
            attempts: 5,
            backoffMs: 500,
          }
        );

        if (!formattedRealtimeMessage.fromMe) {
          const convId = savedMessage?.conversationId || result?.conversation?.id;
          if (convId) {
            try {
              const { resetFollowupOnCustomerResponse } = require('../../../services/aiFollowupEngine');
              resetFollowupOnCustomerResponse(convId).catch(() => {});
            } catch (_) {}
          }
        }

        if (!result?.automationHandled) {
          await runAIForChatDebounced({
            chatId: formattedRealtimeMessage.chatId,
            incomingFormattedMessage: {
              ...formattedRealtimeMessage,
              url: realtimeMediaPayload?.url || result?.message?.mediaUrl || mediaPayload?.url || null,
              mediaType: realtimeMediaPayload?.type || result?.message?.mediaType || null,
            },
            session,
            sock,
          });
        }
      } catch (error) {
          // eslint-disable-next-line no-console
          console.warn(
            `[WHATSAPP] AI auto-reply skipped for ${formattedRealtimeMessage.chatId}:`,
            error?.message || error
          );
        }
      }
    }
    require('../historySync').historySync.receive(normalizedSessionName, messages || [], [], 'live_unknown')
      .catch(() => pushConnectionLog(session, 'error', 'history_sync', 'Falha ao guardar amostra incremental.'));
  });

  sock.ev.on('messages.update', async (updates) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] messages.update: updatesCount=${updates?.length || 0}`);
      for (const u of updates || []) {
        console.log(`[DEBUG_WHATSAPP]   u: ${u?.key?.id} -> status=${u?.update?.status}, JID=${u?.key?.remoteJid}`);
      }
    }
    await emitMessageUpdates(io, updates, normalizedSessionName);

    // Phase 5: Track ACK state transitions
    const ackResults = messageAckPipeline.processBaileysStatusBatch(updates);
    for (const ackEntry of ackResults) {
      messageAckPipeline.emitAckUpdate(io || global.io, ackEntry);
    }

    for (const update of updates || []) {
      (io || global.io)?.emit('message_status', {
        id: update?.key?.id || null,
        status: update?.update?.status,
      });
    }

    await onMessageUpdate({
      session,
      sessionId: normalizedSessionName,
      updates,
    });
  });

  sock.ev.on('message-receipt.update', async (receipts) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    if (process.env.DEBUG_WHATSAPP === 'true') {
      console.log(`[DEBUG_WHATSAPP] message-receipt.update: receiptsCount=${receipts?.length || 0}`);
      for (const r of receipts || []) {
        console.log(`[DEBUG_WHATSAPP]   r: ${r?.key?.id} -> JID=${r?.key?.remoteJid}, read=${r?.receipt?.readTimestamp}, receipt=${r?.receipt?.receiptTimestamp}`);
      }
    }
    for (const receipt of receipts || []) {
      const messageId = receipt?.key?.id;
      if (!messageId) continue;

      const remoteJid = receipt?.key?.remoteJid;
      // Map Baileys receipt updates to ack status
      let mappedStatus = null;
      if (receipt.receipt?.readTimestamp) {
        mappedStatus = messageAckPipeline.ACK_STATES.READ;
      } else if (receipt.receipt?.receiptTimestamp) {
        mappedStatus = messageAckPipeline.ACK_STATES.DEVICE_ACK;
      }

      if (mappedStatus) {
        const ackEntry = messageAckPipeline.transitionAck(messageId, mappedStatus, {
          chatId: normalizePhone(remoteJid),
          sessionId: normalizedSessionName,
        });
        if (ackEntry) {
          messageAckPipeline.emitAckUpdate(io || global.io, ackEntry);
        }
      }
    }
  });

  // ── Chats sync (fired after initial connection) ─────────────────────────
  // Baileys emits 'chats.set' when the initial chat list arrives after
  // authentication. We capture this to ensure:
  //   1. The realtime store is populated (in-memory, for WS emission)
  //   2. Each 1:1 conversation is persisted to PostgreSQL (for Inbox hydration)
  //
  // Without (2), restarting PM2 empties the Inbox because GET /api/conversations
  // reads from the DB — not from the in-memory store.
  sock.ev.on('chats.set', ({ chats: chatList = [] }) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    if (!Array.isArray(chatList) || chatList.length === 0) {
      return;
    }

    // eslint-disable-next-line no-console
    console.log(
      `[WHATSAPP] chats.set session=${normalizedSessionName} count=${chatList.length}`
    );

    const store = ensureRealtimeStore(session);

    // Batch for DB persist — individual chats only (groups use a different schema)

    for (const chat of chatList) {
      const chatId = chat?.id;
      if (!isValidRealtimeChatId(chatId)) {
        continue;
      }

      const isGroup = String(chatId).endsWith('@g.us');
      const name = chat?.name || chat?.subject || chatId;
      const isArchived = Boolean(chat?.archived || chat?.archive);

      // 1. Update in-memory realtime store
      if (!store.chats[chatId]) {
        store.chats[chatId] = createRealtimeChatState({
          chatId,
          isGroup,
          name,
          archived: isArchived,
        });
      } else {
        if (name) {
          store.chats[chatId].name = name;
        }
        store.chats[chatId].archived = isArchived;
      }

      // 2. Queue individual chats for DB persistence
    }

    // Re-emit chats loaded for any late-connecting frontend clients
    emitChatsLoaded(io || global.io, store);

    const hSync = require('../historySync').historySync;
    hSync.receive(normalizedSessionName, [], chatList, 'chats_set', session.companyId || 'default')
      .then(async () => {
        try {
          await hSync.process(session.companyId || 'default', normalizedSessionName);
          const activeIo = io || session.io || global.io;
          if (activeIo) {
            activeIo.emit('conversation:update', { sessionId: normalizedSessionName });
            activeIo.emit('conversation_updated', { sessionId: normalizedSessionName });
            activeIo.emit('chats:loaded', { sessionId: normalizedSessionName });
            activeIo.emit('chats_loaded', { sessionId: normalizedSessionName });
            activeIo.emit('inbox:refresh', { sessionId: normalizedSessionName });
          }
        } catch (_) {}
      })
      .catch(() => pushConnectionLog(session, 'error', 'history_sync', 'Falha ao guardar lista de conversas.'));
  });

  // ── History sync (fired when the connection retrieves historical messages/chats) ──
  sock.ev.on('messaging-history.set', ({ chats = [], contacts = [], messages = [], syncType, progress, peerDataRequestSessionId }) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;

    const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';

    // 1. Ingest contacts to update names, pushNames, and profile info
    if (Array.isArray(chats) && chats.length > 0) {
      for (const chat of chats) {
        if (chat && (chat.lidJid || chat.lid || chat.pnJid)) {
          processContactForLidMapping(
            { id: chat.id, lid: chat.lidJid || chat.lid, pnJid: chat.pnJid || chat.jid },
            companyId
          );
        }
      }
    }
    if (Array.isArray(contacts) && contacts.length > 0) {
      for (const contact of contacts) {
        processContactForLidMapping(contact, companyId);
      }
      contactsEngine.fullSync(contacts, normalizedSessionName, companyId, io || global.io).catch(() => {});
    }

    // 2. Durable history ingestion
    const hSync = require('../historySync').historySync;
    hSync.receive(normalizedSessionName, messages, chats, 'history_sync', companyId)
      .then(async () => {
        try {
          await hSync.correlateHistoryResponse(companyId, normalizedSessionName, { peerDataRequestSessionId });
          await hSync.process(companyId, normalizedSessionName, { syncType, progress });
          const activeIo = io || session.io || global.io;
          if (activeIo) {
            activeIo.emit('conversation:update', { sessionId: normalizedSessionName });
            activeIo.emit('conversation_updated', { sessionId: normalizedSessionName });
            activeIo.emit('chats:loaded', { sessionId: normalizedSessionName });
            activeIo.emit('chats_loaded', { sessionId: normalizedSessionName });
            activeIo.emit('inbox:refresh', { sessionId: normalizedSessionName });
          }
        } catch (_) {}
      })
      .catch(() => pushConnectionLog(session, 'error', 'history_sync', 'Falha ao guardar lote de histórico. Retome a sincronização.'));
  });

  // ── Chats update (name/archive changes) ─────────────────────────────────
  sock.ev.on('chats.update', async (updates) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    const store = ensureRealtimeStore(session);
    const activeIo = io || session.io || global.io;

    for (const update of updates || []) {
      const chatId = update?.id;
      if (!chatId) {
        continue;
      }

      const isGroup = String(chatId).endsWith('@g.us');
      if (!store.chats[chatId]) {
        store.chats[chatId] = createRealtimeChatState({
          chatId,
          isGroup,
          name: update.name || chatId,
        });
      }

      if (update.name) {
        store.chats[chatId].name = update.name;
      }

      const isArchived = typeof update.archive === 'boolean'
        ? update.archive
        : (typeof update.archived === 'boolean' ? update.archived : null);

      if (isArchived !== null) {
        store.chats[chatId].archived = isArchived;
        store.chats[chatId].updatedAt = Date.now();

        // Sync to database
        try {
          const conversationRepository = require('../../../src/data/repositories/conversationRepository');
          const updatedConv = await conversationRepository.updateConversationState(chatId, {
            status: isArchived ? 'archived' : 'open',
            archived: isArchived,
            archived_at: isArchived ? new Date() : null
          }, historyOwner || session.companyId || 'default');

          const conversationId = updatedConv ? String(updatedConv.id) : chatId;
          const eventPayload = {
            chatId: conversationId,
            conversationId,
            jid: chatId,
            archived: isArchived,
            status: isArchived ? 'archived' : 'open'
          };

          if (activeIo) {
            if (isArchived) {
              activeIo.emit('chat_archived', eventPayload);
            } else {
              activeIo.emit('chat_unarchived', eventPayload);
            }

            if (updatedConv) {
              activeIo.emit('conversation:update', updatedConv);
              activeIo.emit('conversation_updated', updatedConv);
            }
          }

          emitChatUpdated(activeIo, store.chats[chatId]);
          emitChatsLoaded(activeIo, store);
          emitRealtimeMetrics(activeIo, store);
        } catch (err) {
          console.error('[WHATSAPP_SYNC] Failed to sync archive state to database:', err.message);
        }
      }

      const isPinned = typeof update.pin === 'boolean'
        ? update.pin
        : (typeof update.pinned === 'boolean' ? update.pinned : null);

      if (isPinned !== null) {
        store.chats[chatId].isPinned = isPinned;
        store.chats[chatId].updatedAt = Date.now();

        // Sync to database
        try {
          const conversationRepository = require('../../../src/data/repositories/conversationRepository');
          const updatedConv = await conversationRepository.updateConversationState(chatId, {
            is_pinned: isPinned,
            pinned_at: isPinned ? new Date() : null,
          });

          const conversationId = updatedConv ? String(updatedConv.id) : chatId;
          const eventPayload = {
            chatId: conversationId,
            conversationId,
            jid: chatId,
            is_pinned: isPinned,
            pinned: isPinned,
          };

          if (activeIo) {
            activeIo.emit(isPinned ? 'chat_pinned' : 'chat_unpinned', eventPayload);
            if (updatedConv) {
              activeIo.emit('conversation:update', updatedConv);
              activeIo.emit('conversation_updated', updatedConv);
            }
          }

          emitChatUpdated(activeIo, store.chats[chatId]);
          emitChatsLoaded(activeIo, store);
        } catch (err) {
          console.error('[WHATSAPP_SYNC] Failed to sync pin state to database:', err.message);
        }
      }
    }
  });

  // ── Labels (labels.edit / labels.association) → whatsapp_labels (source=whatsapp) ──
  const labelsCtx = () => ({ companyId: session.companyId || 'default', sessionId: normalizedSessionName, io: io || session.io || global.io });
  sock.ev.on('labels.edit', async (label) => {
    try {
      await require('../labelsSync').handleLabelEdit(label, labelsCtx());
    } catch (err) {
      console.warn('[WHATSAPP_LABELS] Error handling labels.edit:', err.message);
    }
  });

  sock.ev.on('labels.association', async (evt) => {
    try {
      await require('../labelsSync').handleLabelAssociation(evt, labelsCtx());
    } catch (err) {
      console.warn('[WHATSAPP_LABELS] Error handling labels.association:', err.message);
    }
  });

  sock.ev.on('quick-replies.upsert', async (items) => {
    const runImport = async () => {
      try {
        const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
        const { mapQuickReplyAction } = require('../labelsSync');
        const entries = (Array.isArray(items) ? items : [items])
          .filter(Boolean)
          .map((item) => mapQuickReplyAction(item))
          .filter(Boolean);
        if (!entries.length) return;
        const imported = await quickReplyService.importWhatsappQuickReplies(companyId, entries, {
          sessionId: normalizedSessionName,
        });
        const activeIo = io || session.io || global.io;
        if (activeIo && (imported.created || imported.updated || imported.deleted)) {
          activeIo.emit('quick_replies:synced', {
            sessionId: normalizedSessionName,
            companyId,
            extracted: entries.length,
            ...imported,
            source: 'whatsapp',
            timestamp: new Date().toISOString(),
          });
        }
      } catch (err) {
        console.warn('[WHATSAPP_QUICK_REPLIES] Error handling quick-replies.upsert:', err?.message || err);
      }
    };
    const chained = Promise.resolve(session._pendingQuickReplyImport)
      .catch(() => {})
      .then(runImport);
    session._pendingQuickReplyImport = chained;
    await chained;
  });

  // ── Contacts sync ──────────────────────────────────────────────────────
  sock.ev.on('contacts.set', ({ contacts = [] }) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    for (const contact of contacts || []) {
      processContactForLidMapping(contact, companyId);
    }
    contactsEngine.fullSync(
      contacts || [],
      normalizedSessionName,
      companyId,
      io || global.io
    ).catch((err) => {
      console.error(`[WHATSAPP] ContactsEngine sync failed on contacts.set: ${err?.message || err}`);
    });
  });

  sock.ev.on('contacts.upsert', (contacts) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    for (const contact of contacts || []) {
      processContactForLidMapping(contact, companyId);
    }
    contactsEngine.fullSync(
      contacts || [],
      normalizedSessionName,
      companyId,
      io || global.io
    ).catch((err) => {
      console.error(`[WHATSAPP] ContactsEngine sync failed on contacts.upsert: ${err?.message || err}`);
    });
  });

  sock.ev.on('contacts.update', (updates) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;
    const store = ensureRealtimeStore(session);
    if (!store.contacts) {
      store.contacts = Object.create(null);
    }

    const companyId = session.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    for (const contact of updates || []) {
      const id = contact?.id || '';
      if (!id) {
        continue;
      }

      processContactForLidMapping(contact, companyId);

      store.contacts[id] = { ...(store.contacts[id] || {}), ...contact };
      const normalizedId = normalizeContactKey(id);
      if (normalizedId) {
        store.contacts[normalizedId] = store.contacts[id];
      }
    }

    // Sync through ContactsEngine pipeline (incremental + persist + emit)
    contactsEngine.fullSync(
      updates || [],
      normalizedSessionName,
      companyId,
      io || global.io
    ).catch((err) => {
      console.error(`[WHATSAPP] ContactsEngine sync failed: ${err?.message || err}`);
    });

    // eslint-disable-next-line no-console
    console.log(
      `[WHATSAPP] contacts.update session=${normalizedSessionName} count=${(updates || []).length}`
    );
  });

  sock.ev.on('presence.update', async (presence) => {
    session.lastPingAt = Date.now();
    if (session.isDisposed || session.isClosing) return;

    const remoteJid = presence?.id;
    if (!remoteJid) return;

    const phone = remoteJid.split('@')[0];
    const companyId = process.env.DEFAULT_COMPANY_ID || 'default';

    const participantPresences = presence.presences || {};
    let status = 'unavailable';
    if (participantPresences[remoteJid]?.lastKnownPresence) {
      status = participantPresences[remoteJid].lastKnownPresence;
    } else if (presence.presence) {
      status = presence.presence;
    }

    const presenceState = ['available', 'composing', 'recording'].includes(status) ? 'online' : 'offline';

    try {
      const conversationRepository = require('../../../src/data/repositories/conversationRepository');
      const conversation = await conversationRepository.getConversationByPhone(phone, companyId);
      if (conversation) {
        const decorated = conversationRuntimeService.decorateConversation(session, conversation);
        decorated.presence = presenceState;

        const ioServer = io || global.io;
        if (ioServer) {
          ioServer.emit('conversation:update', decorated);
          ioServer.emit('conversation_updated', decorated);
          ioServer.emit('conversation-update', decorated);

          // Emit typing event for composing/recording
          const isTypingVal = status === 'composing' ? 'composing' : status === 'recording' ? 'recording' : false;
          ioServer.emit('typing', {
            conversationId: conversation.id,
            phone: phone,
            isTyping: isTypingVal
          });
        }
      }
    } catch (err) {
      // ignore
    }
  });

  return session;
}

const lidMapper = require('../shared/lidMapper');

function processContactForLidMapping(contact, companyId = null) {
  if (!contact || typeof contact !== 'object') return;
  const candidates = [
    contact.id,
    contact.jid,
    contact.pnJid,
    contact.phone,
    contact.lid,
    contact.lidJid,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const lidStr = candidates.find((v) => v.endsWith('@lid'))
    || (contact.lid && /^\d{14,}$/.test(String(contact.lid).replace(/\D/g, '')) ? String(contact.lid) : null)
    || (contact.lidJid && /^\d{14,}$/.test(String(contact.lidJid).replace(/\D/g, '')) ? String(contact.lidJid) : null);

  const jidStr = candidates.find((v) => v.endsWith('@s.whatsapp.net') || v.endsWith('@c.us'))
    || [contact.pnJid, contact.jid, contact.phone]
      .map((v) => String(v || '').trim())
      .find((v) => {
        if (!v || v.includes('@')) return false;
        const d = v.split(':')[0].replace(/\D/g, '');
        return d.length >= 10 && d.length <= 13;
      });

  if (lidStr && jidStr) {
    const lidDigits = lidStr.split('@')[0].split(':')[0];
    const jidDigits = jidStr.split('@')[0].split(':')[0];
    if (lidDigits && jidDigits && lidDigits !== jidDigits) {
      lidMapper.saveMapping(lidDigits, jidDigits, companyId).catch((err) => {
        console.error('[LID-MAPPER] Failed to save mapping:', err);
      });
    }
  }
}

async function syncQuickRepliesFromBaileys(sessionId = DEFAULT_SESSION, companyId = null, options = {}) {
  const normalizedSessionId = normalizeSessionName(sessionId || DEFAULT_SESSION);
  const session = activeSessions[normalizedSessionId];
  if (!session || session.isDisposed || session.isClosing || !session.sock || typeof session.sock.resyncAppState !== 'function') {
    return { success: false, connected: false, reason: 'session_not_connected', synced: false };
  }

  const isConnected = session.status === 'connected' || Boolean(session.sock?.user?.id);
  if (!isConnected) {
    return { success: false, connected: false, reason: 'session_not_connected', synced: false };
  }

  const resolvedCompanyId = String(companyId || session.companyId || process.env.DEFAULT_COMPANY_ID || 'default').trim() || 'default';
  if (companyId && session.companyId && String(session.companyId).trim() !== String(companyId).trim()) {
    return { success: false, connected: false, reason: 'session_tenant_mismatch', synced: false };
  }
  const forceResync = Boolean(options?.forceResync);

  if (!forceResync) {
    const existing = await quickReplyService.listQuickReplies({
      companyId: resolvedCompanyId,
      sessionId: normalizedSessionId,
      role: 'admin',
    }).catch(() => []);
    const hasWhatsappForSession = existing.some(
      (item) => item.source === 'whatsapp' && (item.sessionId === normalizedSessionId || (!item.sessionId && normalizedSessionId === DEFAULT_SESSION))
    );
    if (hasWhatsappForSession) {
      return { success: true, connected: true, synced: false, skipped: true, reason: 'already_synced' };
    }
  }

  if (typeof session.authState?.keys?.set === 'function') {
    await session.authState.keys.set({ 'app-state-sync-version': { regular: null } });
  }

  const wasBuffering = Boolean(session.sock?.ev?.isBuffering?.());
  await session.sock.resyncAppState(['regular'], false);
  try {
    if (!wasBuffering && session.sock?.ev?.isBuffering?.()) {
      session.sock.ev.flush();
    }
  } catch (_) {}
  if (session._pendingQuickReplyImport) {
    await session._pendingQuickReplyImport.catch(() => {});
  }

  const syncedItems = await quickReplyService.listQuickReplies({
    companyId: resolvedCompanyId,
    sessionId: normalizedSessionId,
    role: 'admin',
  }).catch(() => []);
  const whatsappCount = syncedItems.filter(
    (item) => item.source === 'whatsapp' && (item.sessionId === normalizedSessionId || (!item.sessionId && normalizedSessionId === DEFAULT_SESSION))
  ).length;

  return {
    success: true,
    connected: true,
    synced: true,
    sessionId: normalizedSessionId,
    companyId: resolvedCompanyId,
    count: whatsappCount,
  };
}

const aiDebounceTimers = new Map();
const aiDebounceMessages = new Map();
const inFlightAIChats = new Map();

function isMessageActionable(text, type) {
  if (type === 'sticker') return false;
  if (!text) return false;
  
  const cleanText = text.trim().toLowerCase();
  if (cleanText === '') return false;

  // Always actionable if it contains ad metadata or starts with [Anúncio]
  if (cleanText.includes('[anúncio]') || cleanText.includes('(anúncio:')) {
    return true;
  }

  // Only filter out minimal acknowledgment single-words if not an opening or ad context
  const nonActionableWords = [
    'ok', 'blz', 'valeu', 'joinha', 'show', 'obg',
    'tbm', 'dnd', 'joia', 'vlw', 'obrigado', 'obrigada'
  ];
  if (nonActionableWords.includes(cleanText)) return false;

  const hasAlphanumeric = /[a-zA-Z0-9]/.test(cleanText);
  if (!hasAlphanumeric) {
    return false;
  }

  return true;
}

async function runAIForChatDebounced({ chatId, incomingFormattedMessage, session, sock }) {
  const key = `${session.sessionId}:${chatId}`;

  // Automatic Audio Transcription (Whisper/Groq STT)
  const isAudio =
    incomingFormattedMessage?.mediaType === 'audio' ||
    incomingFormattedMessage?.type === 'audio' ||
    String(incomingFormattedMessage?.text || '').includes('[Áudio]');

  if (isAudio && (!incomingFormattedMessage.text || incomingFormattedMessage.text === '[Áudio]' || incomingFormattedMessage.text === '[media]' || incomingFormattedMessage.text.startsWith('[Áudio]'))) {
    const audioUrl = incomingFormattedMessage.url || incomingFormattedMessage.mediaUrl || incomingFormattedMessage.mediaPath;
    if (audioUrl) {
      try {
        const { transcribeAudio } = require('../../ai.service');
        const companyId = session?.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
        console.log(`[WHATSAPP_AI] Transcribing audio message for ${chatId}...`);
        const existingDbMsg = incomingFormattedMessage.id ? await messageRepository.findById(incomingFormattedMessage.id, companyId).catch(() => null) : null;
        const transcription = existingDbMsg?.transcription || await transcribeAudio({ mediaUrl: audioUrl, companyId });
        if (transcription && transcription.trim()) {
          const cleanTranscript = transcription.trim();
          incomingFormattedMessage.text = `[Áudio Transcrito]: "${cleanTranscript}"`;
          if (incomingFormattedMessage.id && !existingDbMsg?.transcription) {
            const updated = await messageRepository.updateMessageAnalysis(
              incomingFormattedMessage.id,
              { transcription: cleanTranscript, transcribedAt: new Date().toISOString() },
              companyId
            ).catch(() => null);
            if (updated) {
              (session?.io || global.io)?.emit('message:updated', updated);
            }
          }
          console.log(`[WHATSAPP_AI] Audio transcribed for ${chatId}: ${incomingFormattedMessage.text}`);
        }
      } catch (sttErr) {
        console.error('[WHATSAPP_AI] Audio transcription failed:', sttErr?.message || sttErr);
      }
    }
  }

  // Automatic Image Description (Vision)
  const isImage =
    incomingFormattedMessage?.mediaType === 'image' ||
    incomingFormattedMessage?.type === 'image' ||
    String(incomingFormattedMessage?.text || '').includes('[image]');

  if (isImage && (!incomingFormattedMessage.text || incomingFormattedMessage.text === '[image]' || incomingFormattedMessage.text === '[media]')) {
    const imageUrl = incomingFormattedMessage.url || incomingFormattedMessage.mediaUrl || incomingFormattedMessage.mediaPath;
    if (imageUrl) {
      try {
        const { describeImage } = require('../../ai.service');
        const companyId = session?.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
        console.log(`[WHATSAPP_AI] Describing image for ${chatId}...`);
        const description = await describeImage({ mediaUrl: imageUrl, companyId });
        if (description && description.trim()) {
          const caption = incomingFormattedMessage.caption || incomingFormattedMessage.text || '';
          const baseCap = caption !== '[image]' && caption !== '[media]' && caption ? caption + ' ' : '';
          incomingFormattedMessage.text = `${baseCap}[Imagem Analisada]: "${description.trim()}"`;
          console.log(`[WHATSAPP_AI] Image described for ${chatId}: ${incomingFormattedMessage.text}`);
        }
      } catch (visErr) {
        console.error('[WHATSAPP_AI] Image description failed:', visErr?.message || visErr);
      }
    }
  }

  const currentText = String(incomingFormattedMessage?.text || '').trim();
  if (!currentText) return;

  // [SMART-CANCEL] If AI generation is currently in-flight for this chat, abort it and preserve its pending messages for recompilation!
  const currentInFlight = inFlightAIChats.get(key);
  if (currentInFlight) {
    console.log(`[WHATSAPP_AI] [SMART-CANCEL] Aborting in-flight response for ${chatId} because client sent a newer message.`);
    const shouldPrependPrevious = !currentInFlight.abort && Array.isArray(currentInFlight.messages) && currentInFlight.messages.length > 0;
    currentInFlight.abort = true;
    if (shouldPrependPrevious) {
      const existingQueue = aiDebounceMessages.get(key) || [];
      aiDebounceMessages.set(key, [...currentInFlight.messages, ...existingQueue]);
    }
  }

  require('../../outboundQueueService')
    .cancelPendingAiItems({
      companyId: session?.companyId || process.env.DEFAULT_COMPANY_ID || 'default',
      sessionId: session?.sessionId || DEFAULT_SESSION,
      phone: normalizePhone(chatId),
      conversationId: incomingFormattedMessage?.conversationId || null,
    })
    .catch(() => {});

  if (!aiDebounceMessages.has(key)) {
    aiDebounceMessages.set(key, []);
  }
  aiDebounceMessages.get(key).push(incomingFormattedMessage);

  if (aiDebounceTimers.has(key)) {
    clearTimeout(aiDebounceTimers.get(key));
  }

  const timer = setTimeout(async () => {
    aiDebounceTimers.delete(key);
    const messages = aiDebounceMessages.get(key) || [];
    aiDebounceMessages.delete(key);

    if (messages.length === 0) return;

    const concatenatedText = messages.map(m => m.text).join('\n');
    const lastMessage = messages[messages.length - 1];

    const mergedMessage = {
      ...lastMessage,
      text: concatenatedText,
    };

    const inFlightRecord = { abort: false, startedAt: Date.now(), messages };
    inFlightAIChats.set(key, inFlightRecord);

    try {
      await runAIForChat({
        chatId,
        incomingFormattedMessage: mergedMessage,
        session,
        sock,
        inFlightRecord,
      });
    } catch (err) {
      console.error('[DEBOUNCED AI] Failed to run AI for chat:', chatId, err.message);
    } finally {
      if (inFlightAIChats.get(key) === inFlightRecord) {
        inFlightAIChats.delete(key);
      }
    }
  }, 4500);

  aiDebounceTimers.set(key, timer);
}

const IV_LENGTH = 16;
function getEncryptionKey() {
  const rawKey = process.env.ENCRYPTION_KEY || '';
  return require('crypto').createHash('sha256').update(rawKey).digest();
}

function decrypt(text) {
  if (!text) return '';
  if (!text.includes(':')) {
    return text;
  }
  const currentKey = getEncryptionKey();
  try {
    const parts = text.split(':');
    const iv = Buffer.from(parts.shift(), 'hex');
    const encryptedText = Buffer.from(parts.join(':'), 'hex');
    const decipher = require('crypto').createDecipheriv('aes-256-cbc', currentKey, iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch (err) {
    try {
      const legacyKey = require('crypto').createHash('sha256').update(process.env.JWT_SECRET || 'ZAPFLOW_SECURE_SALT_KEY_2026').digest();
      const parts = text.split(':');
      const iv = Buffer.from(parts.shift(), 'hex');
      const encryptedText = Buffer.from(parts.join(':'), 'hex');
      const decipher = require('crypto').createDecipheriv('aes-256-cbc', legacyKey, iv);
      let decrypted = decipher.update(encryptedText);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      return decrypted.toString();
    } catch (legacyErr) {
      return text;
    }
  }
}

function resolveProviderBaseUrl(providerId) {
  if (providerId === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta/openai';
  if (providerId === 'groq') return 'https://api.groq.com/openai/v1';
  if (providerId === 'deepseek') return 'https://api.deepseek.com/v1';
  if (providerId === 'openrouter') return 'https://openrouter.ai/api/v1';
  if (providerId === 'ollama') return 'http://localhost:11434/v1';
  return 'https://api.openai.com/v1';
}

async function rewriteToSpokenTone(text, companyId) {
  try {
    const axios = require('axios');
    const { query } = require('../../../src/infrastructure/config/database');
    const { rows } = await query(
      `SELECT * FROM provider_keys WHERE tenant_id = $1 AND enabled = TRUE LIMIT 1`,
      [companyId || 'default']
    );
    if (rows.length === 0) return text;
    const dbProvider = rows[0];
    const apiKey = decrypt(dbProvider.api_key);
    const model = dbProvider.model || 'gpt-4o-mini';
    const providerId = dbProvider.provider.toLowerCase();

    if (providerId !== 'openai' && providerId !== 'google' && providerId !== 'gemini' && providerId !== 'groq' && providerId !== 'deepseek') {
      return text;
    }

    const baseURL = resolveProviderBaseUrl(providerId);

    const response = await axios.post(
      `${baseURL}/chat/completions`,
      {
        model,
        messages: [
          {
            role: 'system',
            content: 'Você é um assistente de vendas humanizado. Sua tarefa é reescrever o texto a seguir para um tom falado, natural, coloquial e humanizado, como se estivesse gravando um áudio rápido, dinâmico e direto no WhatsApp. Remova qualquer formatação markdown (como negritos ou itálicos), não use hashtags, evite emojis e não use saudações formais.'
          },
          { role: 'user', content: text }
        ],
        temperature: 0.7,
        max_tokens: 300,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      }
    );
    const rewritten = response.data?.choices?.[0]?.message?.content;
    return rewritten ? rewritten.trim() : text;
  } catch (err) {
    console.warn('[WHATSAPP_AI] Failed to rewrite text for voice, using original text:', err.message);
    return text;
  }
}

const activeCatchupLocks = new Set();

async function catchUpUnansweredConversations({
  companyId = 'default',
  sessionId = DEFAULT_SESSION,
  maxAgeHours = 14,
  staggerMs = 14000,
  limit = 15,
  waitForCompletion = false,
} = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanSessionId = normalizeSessionName(sessionId || DEFAULT_SESSION);
  const lockKey = `${cleanCompany}:${cleanSessionId}`;
  if (activeCatchupLocks.has(lockKey)) {
    return { started: false, queued: 0, reason: 'catchup_already_running' };
  }

  const session = activeSessions[cleanSessionId];
  if (!session || session.status !== 'connected' || !session.sock || session.automationPaused === true || session.systemConnected === false) {
    return { started: false, queued: 0, reason: session?.automationPaused ? 'session_automation_paused' : 'session_not_ready' };
  }

  activeCatchupLocks.add(lockKey);
  let candidates = [];
  const { pool } = require('../../../src/infrastructure/config/database');
  const safeHours = Math.max(1, Math.min(72, Number(maxAgeHours) || 14));
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
  const safeStaggerMs = Math.max(5000, Number(staggerMs) || 14000);

  try {
    const candidatesRes = await pool.query(
      `SELECT c.id AS conversation_id,
              COALESCE(c.remote_jid, CASE WHEN l.phone IS NOT NULL THEN l.phone || '@s.whatsapp.net' ELSE NULL END) AS chat_id,
              l.phone,
              l.name
       FROM conversations c
       LEFT JOIN leads l ON l.id = c.lead_id AND l.company_id = c.company_id
       WHERE c.company_id = $1
         AND c.session_id = $2
         AND c.ai_enabled = true
         AND c.status = 'open'
         AND COALESCE(c.remote_jid, '') NOT LIKE '%@g.us'
         AND c.last_message_at >= NOW() - ($3::text || ' hours')::interval
         AND NOT EXISTS (
           SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.from_me = true
         )
         AND EXISTS (
           SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.from_me = false
         )
       ORDER BY c.last_message_at ASC
       LIMIT $4`,
      [cleanCompany, cleanSessionId, String(safeHours), safeLimit]
    );
    candidates = (candidatesRes.rows || []).filter((row) => Boolean(row.chat_id));
  } catch (err) {
    activeCatchupLocks.delete(lockKey);
    throw err;
  }

  if (candidates.length === 0) {
    activeCatchupLocks.delete(lockKey);
    return { started: true, queued: 0, conversationIds: [] };
  }

  const runWorker = async () => {
    const results = [];
    try {
      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        if (index > 0) {
          await sleep(safeStaggerMs);
        }

        const liveSession = activeSessions[cleanSessionId];
        if (!liveSession || liveSession.status !== 'connected' || !liveSession.sock || liveSession.automationPaused === true || liveSession.systemConnected === false) {
          results.push({ conversationId: candidate.conversation_id, skipped: 'session_unavailable' });
          continue;
        }

        // Re-check before sending in case a human operator already answered while queue waited
        const recheck = await pool.query(
          `SELECT c.ai_enabled, c.status,
                  (SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.from_me = true) AS outbound_count
           FROM conversations c
           WHERE c.id = $1 AND c.company_id = $2
           LIMIT 1`,
          [candidate.conversation_id, cleanCompany]
        ).catch(() => ({ rows: [] }));

        const state = recheck.rows[0];
        if (!state || state.ai_enabled === false || state.status !== 'open' || Number(state.outbound_count || 0) > 0) {
          results.push({ conversationId: candidate.conversation_id, skipped: 'already_answered_or_disabled' });
          continue;
        }

        const dbMessages = await messageRepository.findByConversationId(candidate.conversation_id, cleanCompany).catch(() => []);
        const inboundTexts = [];
        let lastInbound = null;
        for (const msg of Array.isArray(dbMessages) ? dbMessages : []) {
          if (msg.fromMe || msg.from_me) continue;
          lastInbound = msg;
          const body = String(msg.transcription || msg.content || msg.text || '').trim();
          if (body && body !== '[image]' && body !== '[media]') {
            inboundTexts.push(body);
          } else if ((msg.mediaType || msg.type) === 'audio' && (msg.mediaPath || msg.mediaUrl)) {
            try {
              const { transcribeAudio } = require('../../ai.service');
              const tx = await transcribeAudio({ mediaUrl: msg.mediaUrl || msg.mediaPath, companyId: cleanCompany });
              if (tx && tx.trim()) inboundTexts.push(`[Áudio Transcrito]: "${tx.trim()}"`);
            } catch (_) {}
          }
        }

        const combinedText = inboundTexts.join('\n').trim();
        if (!combinedText || !lastInbound) {
          results.push({ conversationId: candidate.conversation_id, skipped: 'no_actionable_text' });
          continue;
        }

        try {
          const sentMsg = await runAIForChat({
            chatId: candidate.chat_id,
            incomingFormattedMessage: {
              id: lastInbound.id,
              chatId: candidate.chat_id,
              conversationId: candidate.conversation_id,
              fromMe: false,
              text: combinedText,
              timestamp: lastInbound.timestamp || lastInbound.createdAt || new Date().toISOString(),
              type: 'text',
            },
            session: liveSession,
            sock: liveSession.sock,
          });
          results.push({ conversationId: candidate.conversation_id, sent: Boolean(sentMsg?.id), messageId: sentMsg?.id || null });
        } catch (err) {
          results.push({ conversationId: candidate.conversation_id, error: err?.message || String(err) });
        }
      }
      return results;
    } finally {
      activeCatchupLocks.delete(lockKey);
    }
  };

  if (waitForCompletion) {
    const results = await runWorker();
    return { started: true, queued: candidates.length, conversationIds: candidates.map((c) => c.conversation_id), results };
  }

  void runWorker().catch((err) => {
    console.error('[WHATSAPP_AI] catchUpUnansweredConversations error:', err?.message || err);
  });
  return { started: true, queued: candidates.length, conversationIds: candidates.map((c) => c.conversation_id) };
}

module.exports = {
  addMessageToRealtimeStore,
  buildMediaEventPayload,
  catchUpUnansweredConversations,
  createStableSession,
  ensureEnterpriseQueues,
  ensureSessionPath,
  ensureSessionsDirectory,
  loadRealtimeHistory,
  runAIForChat,
  shouldRefreshSummary,
  syncQuickRepliesFromBaileys,
  processContactForLidMapping,
};
