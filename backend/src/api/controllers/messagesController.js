const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const { query: dbQuery } = require('../../infrastructure/config/database');

const sessionManager = require('../../../services/sessionManager');
const messageService = require('../../../services/messageService');
const conversationRepository = require('../../data/repositories/conversationRepository');
const messageRepository = require('../../data/repositories/messageRepository');
const whatsappService = require('../../../services/whatsappService');
const MessageAuditService = require('../../../services/messageAuditService');
const messageStore = require('../../data/store/messageStore');
const webhookService = require('../../../services/webhookService');
const aiIntelligenceService = require('../../../services/aiIntelligenceService');

const messageDedupeService = require('../../../services/messageDedupeService');
const messageAckPipeline = require('../../../services/messageAckPipeline');
const correlationTracker = require('../../../services/correlationTracker');
const outboundQueueService = require('../../../services/outboundQueueService');
const { resolveOutboundContext } = require('./messages/shared');
const { emitToTenantWithAliases } = require('../../../services/realtime/tenantRooms');

// Phase 2a: pure helpers live under ./messages/*. Names are destructured here
// so all internal callers and module.exports stay byte-compatible.
const messagesHelpers = require('./messages');
const {
  MEDIA_TEMP_PUBLIC_PREFIX,
  buildMediaUrl,
  buildStandardNewMessageEnvelope,
  dedupeMessages,
  emitConversationSnapshotImmediate,
  emitInboxRealtimeEvent,
  emitInboxRealtimeEventFromStore,
  emitSocketEvent,
  ensureConversationForMessage,
  extensionFromMimeType,
  formatApiMessage,
  getRequestedSessionId,
  getStore,
  inferMediaType,
  isBase64MediaInput,
  loadMessagesForChat,
  normalizeChatId,
  normalizeMessagesForApi,
  persistIncomingMessageInMemory,
  persistOutgoingMessageRecord,
  registerIncomingMessage,
  registerOutgoingMessage,
  saveBase64MediaToTempFile,
  scheduleConversationRevalidation,
  shouldPersistExternalMessageId,
  sortMessagesAsc,
  toExactMessageText,
  toIsoTimestamp,
} = messagesHelpers;

const FAST_FALLBACK_TIMEOUT_MS = Math.max(Number(process.env.API_FALLBACK_TIMEOUT_MS) || 2500, 500);

async function runWithFastFallback(work, fallbackValue = null) {
  let timer = null;

  try {
    return await Promise.race([
      Promise.resolve()
        .then(work)
        .then((value) => ({
          degraded: false,
          fallback: 'none',
          value,
          warning: null,
        })),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          resolve({
            degraded: true,
            fallback: 'timeout',
            value: fallbackValue,
            warning: 'Request exceeded the fast-path timeout. Returned memory fallback.',
          });
        }, FAST_FALLBACK_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    return {
      degraded: true,
      fallback: 'error',
      value: fallbackValue,
      warning: error?.message || String(error),
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

// Phase 2a: getRequestedSessionId, normalizeChatId, toIsoTimestamp,
// buildStandardNewMessageEnvelope moved to controllers/messages/shared.js.

// Phase 2a: persistIncomingMessageInMemory moved to
//          controllers/messages/receive/persistMemory.js.

// Phase 2a: sortMessagesAsc, dedupeMessages, normalizeMessagesForApi
//          moved to controllers/messages/sync/collectionOps.js.

// Phase 2a: loadMessagesForChat moved to
//          controllers/messages/sync/loadMessagesForChat.js.

// Phase 2b-3: scheduleConversationRevalidation, emitConversationSnapshotImmediate,
//          emitInboxRealtimeEvent, emitInboxRealtimeEventFromStore
//          moved to controllers/messages/realtime/inboxEvents.js.

// Phase 2a: emitSocketEvent, toExactMessageText, formatApiMessage moved to
//          controllers/messages/shared.js.
// Phase 2a: inferMediaType, isBase64MediaInput, extensionFromMimeType,
//          saveBase64MediaToTempFile moved to controllers/messages/media/helpers.js.

// Phase 2b-3b: ensureConversationForMessage, persistOutgoingMessageRecord
//          moved to controllers/messages/send/persistOutgoing.js.
// Phase 2b-3b: registerIncomingMessage, registerOutgoingMessage
//          moved to controllers/messages/receive/register.js.

const OUTBOUND_ACK_TIMEOUT_MS = Math.max(3000, Number(process.env.WHATSAPP_SEND_ACK_TIMEOUT_MS) || 10000);
const ACCEPTED_ACK_STATES = new Set([
  messageAckPipeline.ACK_STATES.SERVER_ACK,
  messageAckPipeline.ACK_STATES.DEVICE_ACK,
  messageAckPipeline.ACK_STATES.READ,
  messageAckPipeline.ACK_STATES.PLAYED,
]);

function waitForWhatsappServerAck(messageId, timeoutMs = OUTBOUND_ACK_TIMEOUT_MS) {
  const current = messageAckPipeline.getAckState(messageId);
  if (current && ACCEPTED_ACK_STATES.has(current.status)) {
    return Promise.resolve(current);
  }
  if (current?.status === messageAckPipeline.ACK_STATES.FAILED) {
    return Promise.resolve(current);
  }

  return new Promise((resolve) => {
    const finish = (entry) => {
      if (!entry || (!ACCEPTED_ACK_STATES.has(entry.status) && entry.status !== messageAckPipeline.ACK_STATES.FAILED)) {
        return;
      }
      clearTimeout(timer);
      messageAckPipeline.ackEmitter.off(messageId, finish);
      resolve(entry);
    };
    const timer = setTimeout(() => {
      messageAckPipeline.ackEmitter.off(messageId, finish);
      resolve(null);
    }, timeoutMs);
    messageAckPipeline.ackEmitter.on(messageId, finish);

    const latest = messageAckPipeline.getAckState(messageId);
    if (latest && (ACCEPTED_ACK_STATES.has(latest.status) || latest.status === messageAckPipeline.ACK_STATES.FAILED)) {
      finish(latest);
    }
  });
}
async function sendMessage(req, res) {
  let context;
  try {
    context = await resolveOutboundContext(req);
  } catch (error) {
    return res.status(error.status || 503).json({ success: false, code: error.code || 'SEND_VALIDATION_FAILED', error: error.status ? error.message : 'Não foi possível validar o envio. Tente novamente.' });
  }
  const {
    _transportMediaPath,
    chatId,
    contactId,
    conversationId,
    fileName,
    mediaPath = null,
    mediaType = null,
    message,
    mimetype,
    mimeType,
    phone,
    ptt,
    sessionId,
    sessionName,
    text,
  } = req.body;
  const resolvedInputMimetype = mimetype || mimeType || null;
  const store = getStore(req);
  const correlationId = String(req.correlationId || req.body?.requestId || '').trim() || correlationTracker.generateMessageTraceId();
  const { companyId, normalizedPhone, targetJidOrPhone, targetSessionName, session } = context;
  correlationTracker.traceLog(correlationId, 'api.received', 'Outbound message request received.', {
    companyId,
    conversationId,
    hasMedia: Boolean(mediaPath || _transportMediaPath),
  });
  let mediaTransportPath;
  let ownedMediaReference;
  try {
    if (mediaPath || _transportMediaPath) {
      const mediaService = require('../../../services/enterprise/media-service');
      const reference = mediaService.normalizeMediaReference(mediaPath || messageService.toPublicMediaPath(_transportMediaPath));
      if (!await mediaService.canAccessMedia(reference, companyId)) return res.status(403).json({ success: false, error: 'Arquivo não pertence à empresa autenticada.' });
      ownedMediaReference = reference;
      mediaTransportPath = await mediaService.findMediaFile(reference);
      if (!mediaTransportPath) {
        const { resolveLocalMediaDiskPath } = require('../../../services/whatsapp/media/payload');
        mediaTransportPath = resolveLocalMediaDiskPath(reference);
      }
      if (!mediaTransportPath && mediaType !== 'product' && mediaType !== 'catalog') {
        return res.status(404).json({ success: false, error: 'Arquivo de mídia indisponível.' });
      }
      if (mediaTransportPath) {
        await messageService.assertLocalMediaPathExists(mediaTransportPath);
      }
    }
  } catch (error) {
    return res.status(error.code === 'MEDIA_PATH_FORBIDDEN' ? 403 : 400).json({ success: false, error: 'Falha ao processar arquivo de mídia.' });
  }
  const resolvedMediaType =
    String(mediaType || '').toLowerCase() === 'file'
      ? 'document'
      : (mediaType || inferMediaType(mediaTransportPath || mediaPath));
  const resolvedText = toExactMessageText(message || text || null) || null;
  const persistedMediaPath = ownedMediaReference || null;
  const sock = session?.sock;

  // Auto-activate runtime if inactive so message sending is never blocked
  if (!sessionManager.isRuntimeActive()) {
    sessionManager.setRuntimeActive(true);
  }

  if (!normalizedPhone || (!resolvedText && !mediaTransportPath && !mediaPath)) {
    return res.status(400).json({
      error: 'The field phone/chatId and at least one of text/message or mediaPath are required.',
    });
  }

  if (!sock) {
    return res.status(409).json({
      error: 'No active WhatsApp session is available.',
    });
  }

  if (session.systemConnected === false) {
    return res.status(409).json({
      error: `Session ${targetSessionName} is disconnected from system processing.`,
      sessionId: targetSessionName,
      success: false,
    });
  }

  const ownSessionPhones = new Set();
  const addOwnPhone = (value) => {
    const normalized = whatsappService.normalizePhone(value || '');
    if (normalized) {
      ownSessionPhones.add(normalized);
    }
  };
  addOwnPhone(session?.phone);
  addOwnPhone(session?.sock?.user?.id);
  for (const activeSession of sessionManager.listSessions()) {
    if (String(activeSession.companyId || '') === companyId) addOwnPhone(activeSession?.phone);
  }

  if (ownSessionPhones.has(normalizedPhone)) {
    console.warn('[SEND_MESSAGE] self-send blocked', {
      conversationId,
      phone,
      chatId,
      target: targetJidOrPhone,
      normalizedPhone,
      sessionId: session?.sessionId || targetSessionName,
    });
    return res.status(422).json({
      code: 'WHATSAPP_SELF_SEND_BLOCKED',
      error: 'Destino igual ao numero conectado da sessao. Selecione o contato real antes de enviar.',
      phone: normalizedPhone,
      sessionId: session?.sessionId || targetSessionName,
      success: false,
    });
  }

  // Claim the idempotency key only after destination/session validation. A
  // rejected offline/invalid request must remain retryable with the same key.
  const idempotencyKey = JSON.stringify([companyId, targetSessionName, context.conversationId || normalizedPhone, correlationId]);
  if (!messageDedupeService.markSeen('outbound_request', idempotencyKey, 5 * 60 * 1000)) {
    const existing = outboundQueueService.findByCorrelation(correlationId, companyId, { sessionId: targetSessionName, conversationId: context.conversationId, phone: normalizedPhone });
    if (existing) return res.status(200).json({ success: true, duplicate: true, correlationId, queueId: existing.id, status: existing.state });
    return res.status(409).json({ success: false, code: 'SEND_IN_PROGRESS', error: 'Este envio ainda está sendo preparado. Aguarde e tente novamente.' });
  }

  let apiMessage;
  try {
    const deliveryStatus = 'pending';
    let memEntry;
    let persistedResult;

    // 1. Immediately persist to database as pending
    if (!store.databaseEnabled) {
      memEntry = messageStore.addMessage(normalizedPhone, {
        content: resolvedText || '',
        createdAt: new Date().toISOString(),
        fromMe: true,
        mediaPath: persistedMediaPath || mediaTransportPath || mediaPath || null,
        mediaType: resolvedMediaType || null,
        sessionId: session?.sessionId || targetSessionName,
        conversationId: context.conversationId || `chat-${normalizedPhone}`,
        companyId,
        status: deliveryStatus,
      });

      MessageAuditService.log('message_sent_memory', {
        phone: normalizedPhone,
        text: resolvedText,
      });

      apiMessage = {
        conversationId: memEntry?.conversationId || `chat-${normalizedPhone}`,
        content: resolvedText || '',
        createdAt: memEntry?.createdAt || new Date().toISOString(),
        fromMe: true,
        id: memEntry?.id,
        mediaPath: messageService.toPublicMediaPath(memEntry?.mediaPath || persistedMediaPath || null),
        mediaType: memEntry?.mediaType || null,
        phone: normalizedPhone,
        status: deliveryStatus,
      };
    } else {
      persistedResult = await registerOutgoingMessage(store, {
        companyId,
        contactId: context.contactId,
        conversationId: context.conversationId,
        mediaPath: persistedMediaPath || mediaPath,
        mediaType: resolvedMediaType,
        name: session?.phone || 'Unknown',
        phone: normalizedPhone,
        sessionId: session?.sessionId || targetSessionName,
        source: 'human',
        deferDeliveryEffects: true,
        text: resolvedText,
        status: deliveryStatus,
        whatsappMessageId: null, // Will be updated asynchronously
        remoteJid: targetJidOrPhone,
        participantJid: null,
      });

      if (!persistedResult?.message) {
        MessageAuditService.log('message_failed', {
          error: 'Message persistence failed',
          phone: normalizedPhone,
          text: resolvedText,
        });

        throw new Error('Message persistence failed');
      }
      
      apiMessage = formatApiMessage(persistedResult.message);
    }

    if (!apiMessage?.id) {
      throw new Error('Message persistence failed: missing id.');
    }
    context.conversationId = context.conversationId || apiMessage.conversationId;

    // Success means that the durable queue accepted this pending message.
    const queueItem = await outboundQueueService.enqueue({
      phone: targetJidOrPhone,
      text: resolvedText || '',
      mediaType: resolvedMediaType,
      mediaPath: mediaTransportPath || mediaPath || null,
      fileName,
      sessionId: session?.sessionId || targetSessionName,
      companyId,
      correlationId,
      metadata: {
        source: 'human',
        isManual: true,
        conversationId: context.conversationId || apiMessage.conversationId,
        contactId: context.contactId,
        persistedMessageId: apiMessage.id,
        publicMediaPath: persistedMediaPath,
        mimetype: resolvedInputMimetype,
        ptt: ptt !== undefined ? Boolean(ptt) : resolvedMediaType === 'audio',
        title: req.body?.title,
        price: req.body?.price,
        productId: req.body?.productId || req.body?.code,
        description: req.body?.description,
        ...(store.databaseEnabled ? {} : { memoryMessageId: apiMessage.id }),
      },
    });
    correlationTracker.traceLog(correlationId, 'queue.enqueued', 'Manual outbound message queued.', {
      companyId,
      queueId: queueItem.id,
      messageId: apiMessage.id,
    });

    emitInboxRealtimeEvent(req, { ...apiMessage, companyId });
    let conversationControl = null;
    // 4. Handle AI deactivation after durable queue acceptance.
    if (store.databaseEnabled && context.conversationId) {
      try {
        await dbQuery(
          `UPDATE conversations 
           SET ai_enabled = false, 
               ai_reactivate_at = CASE 
                 WHEN 'desativado' = ANY(COALESCE(tags, '{}')) 
                   OR 'ai_desativado' = ANY(COALESCE(tags, '{}')) 
                   OR 'pausado' = ANY(COALESCE(tags, '{}')) 
                   OR 'atendimento_manual' = ANY(COALESCE(tags, '{}')) 
                   OR 'manual' = ANY(COALESCE(tags, '{}')) 
                   OR 'nao_reativar' = ANY(COALESCE(tags, '{}')) 
                   OR status IN ('paused', 'closed', 'finalizado', 'pago', 'pending_human', 'intervencao_humana')
                   OR COALESCE(funnel_stage, '') IN ('intervencao_humana', 'fechado', 'perdido', 'cancelado', 'aguardando_pix', 'finalizado', 'pago')
                 THEN NULL 
                 ELSE NOW() + INTERVAL '24 hours' 
               END
           WHERE id = $1 AND company_id = $2`,
          [context.conversationId, companyId]
        );
        const runtime = require('../../messaging/inbox/inbox/services/ConversationRuntimeService').registerHumanReply(store, context.conversationId);
        conversationControl = { id: context.conversationId, aiEnabled: false, aiReactivateAt: runtime.aiPausedUntil, controlMode: 'human_active', humanActive: true };
        const io = store?.io || global.io || req.app?.get?.('io') || req.app?.locals?.io;
        if (io) {
          emitToTenantWithAliases(io, companyId, 'conversation_updated', {
            id: context.conversationId,
            ai_enabled: false,
            ...conversationControl,
            ai_reactivate_at: conversationControl.aiReactivateAt
          }, ['conversation:update', 'conversation-update']);
        }
        console.log(`[AI-DEACTIVATE] IA desligada por 24h para conv ${conversationId} devido a msg manual.`);
      } catch (err) {
        console.error('[AI-DEACTIVATE] Error updating DB:', err.message);
      }
    }
    return res.status(200).json({ chatId: normalizeChatId(normalizedPhone), message: apiMessage, queueId: queueItem.id, status: 'pending', conversationControl, success: true });
  } catch (error) {
    messageDedupeService.forget('outbound_request', idempotencyKey);
    if (apiMessage?.id) {
      apiMessage.status = 'error';
      try {
        if (store.databaseEnabled) await dbQuery('UPDATE messages SET status = $1 WHERE id = $2 AND company_id = $3', ['error', apiMessage.id, companyId]);
        else messageStore.updateMessageStatus?.(apiMessage.id, 'error');
        emitToTenantWithAliases(store.io || global.io, companyId, 'message_status', { messageId: apiMessage.id, conversationId: apiMessage.conversationId, status: 'error' }, ['message:status']);
      } catch (persistError) { console.error('[SEND_MESSAGE] Failed to persist queue failure:', persistError.message); }
      return res.status(503).json({ success: false, code: 'QUEUE_ACCEPT_FAILED', error: 'Não foi possível colocar a mensagem na fila. Seu rascunho pode ser reenviado.', message: apiMessage });
    }
    const message = String(error?.message || '');

    const errMsg = message.toLowerCase();
    const isBlockedError = errMsg.includes('blocked') || errMsg.includes('forbidden') || errMsg.includes('recipient unavailable');
    if (isBlockedError && store?.databaseEnabled) {
      try {
        const companyId = req.body?.companyId || req.companyId || req.tenantId || 'default';
        await dbQuery(
          'UPDATE leads SET is_blocked = TRUE WHERE phone = $1 AND company_id = $2',
          [normalizedPhone, companyId]
        );
        console.log(`[CRM] Contact ${normalizedPhone} marked as blocked due to error: ${message}`);
      } catch (dbErr) {
        console.error('[CRM] Failed to update blocked status for lead:', dbErr.message);
      }
    }

    if (error?.code === 'WHATSAPP_NUMBER_NOT_FOUND') {
      return res.status(422).json({
        error: error.message,
        code: error.code,
        jid: error.jid,
        success: false,
      });
    }

    if (error?.code === 'WHATSAPP_JID_VERIFY_FAILED') {
      return res.status(409).json({
        error: error.message,
        code: error.code,
        jid: error.jid,
        success: false,
      });
    }

    if (error?.code === 'MEDIA_FILE_NOT_FOUND') {
      return res.status(404).json({
        error: error.message,
        success: false,
      });
    }

    if (error?.code === 'MEDIA_PATH_FORBIDDEN') {
      return res.status(403).json({
        error: error.message,
        success: false,
      });
    }

    if (error?.code === 'SESSION_UNAVAILABLE' || /socket is not initialized|WhatsApp socket offline/i.test(message)) {
      return res.status(409).json({
        error: /WhatsApp socket offline/i.test(message) ? 'WhatsApp socket offline' : 'No active WhatsApp session is available.',
        success: false,
      });
    }

    if (/connection closed|connection closed unexpectedly|timed out|not connected/i.test(message)) {
      return res.status(409).json({
        error: 'WhatsApp session is disconnected. Reconnect and try again.',
        success: false,
      });
    }

    MessageAuditService.log('message_failed', {
      error: message || String(error),
      phone: normalizedPhone,
      text: resolvedText,
    });

    return res.status(500).json({
      error: 'Internal server error while sending message',
      details: message,
      success: false,
    });
  }
}

async function sendMedia(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  const {
    caption = '',
    chatId,
    file,
    fileName,
    mediaPath,
    mimetype,
    mimeType,
    phone,
    ptt,
    sessionId,
    sessionName,
    type,
  } = req.body || {};

  try {
    await messageService.ensureUploadDirectories();

    const base64Data = isBase64MediaInput(file) ? file : (isBase64MediaInput(mediaPath) ? mediaPath : null);
    const resolvedMediaPath = mediaPath || file || null;
    const resolvedMediaType =
      String(type || '').toLowerCase() === 'file'
        ? 'document'
        : (type || inferMediaType(resolvedMediaPath));
    const resolvedMimetype = mimetype || mimeType || null;
    const resolvedPtt = ptt !== undefined ? Boolean(ptt) : resolvedMediaType === 'audio';

    if (!resolvedMediaPath || !resolvedMediaType) {
      return res.status(400).json({
        error: 'The fields file/mediaPath and type are required for media sending.',
        success: false,
      });
    }

    const mediaService = require('../../../services/enterprise/media-service');
    let uploaded = null;
    if (base64Data) {
      const [header, rawPayload] = String(base64Data).startsWith('data:') ? String(base64Data).split(',', 2) : ['', base64Data];
      const buffer = Buffer.from(String(rawPayload || '').replace(/\s+/g, ''), 'base64');
      if (!buffer.length || buffer.length > 50 * 1024 * 1024) return res.status(400).json({ success: false, error: 'Arquivo vazio ou maior que 50 MB.' });
      uploaded = await mediaService.saveBuffer({ tenantId: req.authTenantId, type: resolvedMediaType, mimeType: resolvedMimetype || header.match(/^data:([^;]+)/)?.[1], sourceFileName: fileName, buffer });
    }
    const isCatalogProduct = resolvedMediaType === 'product' || resolvedMediaType === 'catalog' || String(resolvedMediaPath).includes('assets/catalog');
    let transportMediaPath = resolvedMediaPath;
    let persistedMediaPath = resolvedMediaPath;

    if (!isCatalogProduct) {
      const ownedReference = mediaService.normalizeMediaReference(uploaded?.url || resolvedMediaPath);
      if (!await mediaService.canAccessMedia(ownedReference, req.authTenantId)) return res.status(403).json({ success: false, error: 'Arquivo não pertence à empresa autenticada.' });
      const ownedFile = await mediaService.findMediaFile(ownedReference);
      if (!ownedFile) return res.status(404).json({ success: false, error: 'Arquivo de mídia indisponível.' });
      const resolvedTransportPath = await messageService.resolveOutboundMediaPath(
        ownedFile
      );
      persistedMediaPath = ownedReference;
      transportMediaPath = resolvedTransportPath || resolvedMediaPath;
    }

    req.body = {
      ...req.body,
      chatId: chatId || phone,
      _transportMediaPath: transportMediaPath,
      fileName,
      mediaPath: persistedMediaPath,
      mediaType: resolvedMediaType,
      mimetype: resolvedMimetype,
      ptt: resolvedPtt,
      sessionId,
      sessionName,
      text: caption,
    };

    const originalJson = res.json.bind(res);
    res.json = (payload) => {
      if (res.statusCode === 200 && payload?.message) {
        emitSocketEvent(req, 'media_sent', {
          caption,
          chatId: payload.message.phone || chatId || phone,
          conversationId: payload.message.conversationId,
          file: payload.message.mediaPath || persistedMediaPath,
          fileName: fileName || null,
          id: payload.message.id,
          mediaPath: payload.message.mediaPath || persistedMediaPath,
          mediaType: payload.message.mediaType || resolvedMediaType,
          message: payload.message.content,
          ptt: resolvedPtt,
          timestamp: payload.message.createdAt,
        });
      }

      return originalJson(payload);
    };

    return sendMessage(req, res);
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Failed to process media upload.',
      success: false,
    });
  }
}

async function receiveMessage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const companyId = req.authTenantId;
  const {
    mediaPath = null,
    mediaType = null,
    name,
    phone,
    sessionId,
    text,
  } = req.body;
  const store = getStore(req);
  const requestedSessionId = getRequestedSessionId(req);
  const resolvedIncomingMediaType = mediaType || inferMediaType(mediaPath || '');
  const resolvedIncomingMediaPath = messageService.toPublicMediaPath(
    await messageService.resolveOutboundMediaPath(mediaPath || '')
  ) || null;

  if (!phone || (!text && !resolvedIncomingMediaType && !resolvedIncomingMediaPath)) {
    return res.status(400).json({
      error: 'The field phone and at least one of text or mediaType are required.',
    });
  }

  let savedMessage;

  if (!store.databaseEnabled) {
    const inboxPayload = persistIncomingMessageInMemory(store, {
      mediaPath: resolvedIncomingMediaPath,
      mediaType: resolvedIncomingMediaType || null,
      name,
      phone,
      sessionId: sessionId || requestedSessionId || sessionManager.DEFAULT_SESSION,
      text,
    });

    emitInboxRealtimeEvent(req, inboxPayload);

    return res.status(200).json({
      fallback: 'memory',
      message: inboxPayload,
      success: true,
    });
  }

  // NOTE(bugfix#1): we intentionally do NOT use runWithFastFallback here.
  // A timeout-based race on a write path caused duplicate persistence:
  // the client received a "memory fallback" response, but the original
  // DB write kept running in the background and eventually committed a
  // second row (with a second unreadCount increment and socket event).
  // For at-most-once semantics, wait for the real work; fall back to
  // memory only on actual rejection.
  let persistedValue = null;
  let persistenceError = null;

  try {
    persistedValue = await registerIncomingMessage(store, {
      companyId,
      externalMessageId: req.body?.id || null,
      mediaPath: resolvedIncomingMediaPath,
      mediaType: resolvedIncomingMediaType || null,
      name,
      phone,
      sessionId: sessionId || requestedSessionId || sessionManager.DEFAULT_SESSION,
      text,
    });
  } catch (error) {
    persistenceError = error;
  }

  if (!persistedValue) {
    const warning = persistenceError?.message || 'Falling back to memory persistence.';

    MessageAuditService.log('message_failed', {
      error: warning,
      fallback: true,
      phone,
      text,
    });

    const fallbackMessage = persistIncomingMessageInMemory(store, {
      mediaPath: resolvedIncomingMediaPath,
      mediaType: resolvedIncomingMediaType || null,
      name,
      phone,
      sessionId: sessionId || requestedSessionId || sessionManager.DEFAULT_SESSION,
      text,
    });

    emitInboxRealtimeEvent(req, fallbackMessage);

    return res.status(200).json({
      degraded: true,
      fallback: 'memory',
      message: fallbackMessage,
      success: true,
      warning,
    });
  }

  savedMessage = persistedValue;

  if (savedMessage?.duplicate === true) {
    return res.status(200).json({
      degraded: false,
      duplicate: true,
      fallback: 'none',
      message: null,
      success: true,
      warning: null,
    });
  }

  return res.status(200).json({
    message: (() => {
      const apiMessage = formatApiMessage(savedMessage?.message);
      emitInboxRealtimeEvent(req, apiMessage);
      return apiMessage;
    })(),
    degraded: false,
    fallback: 'none',
    success: true,
    warning: null,
  });
}

async function getMessagesByPhone(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const { phone } = req.params;
  const requestedSessionRaw = String(
    req?.headers?.['x-session-id'] || req?.query?.sessionId || req?.body?.sessionId || ''
  ).trim();
  const requestedSessionId = requestedSessionRaw
    ? sessionManager.normalizeSessionName(requestedSessionRaw)
    : null;
  const companyId = req.authTenantId;

  try {
    const filteredMessages = await messageRepository.getMessagesByPhone(
      phone,
      companyId,
      requestedSessionId
    );

    return res.status(200).json(filteredMessages);
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Failed to fetch messages.',
    });
  }
}

async function listMessages(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const store = getStore(req);
  const requestedSessionRaw = String(
    req?.headers?.['x-session-id'] || req?.query?.sessionId || req?.body?.sessionId || ''
  ).trim();
  const requestedSessionId = requestedSessionRaw
    ? sessionManager.normalizeSessionName(requestedSessionRaw)
    : null;
  const companyId = req.authTenantId;
  const chatId = String(req.query?.chatId || '').trim();
  const cursor = req.query?.cursor || null;
  const limit = Math.min(Math.max(Number(req.query?.limit) || 20, 1), 2000);

  if (chatId) {
    let sourceMessages = [];

    if (store?.databaseEnabled) {
      try {
        sourceMessages = await messageRepository.getMessagesByPhone(
          chatId,
          companyId,
          requestedSessionId
        );
      } catch (error) {
        console.error('[API] Failed to list paginated chat messages from DB:', error.message || error);
      }
    }

    if (!Array.isArray(sourceMessages) || sourceMessages.length === 0) {
      sourceMessages = (Array.isArray(store?.messages) ? store.messages : [])
        .filter(item => String(item.companyId || item.company_id || '') === companyId)
        .filter((item) => {
          const phone = whatsappService.normalizePhone(item?.phone || '');
          const target = whatsappService.normalizePhone(chatId || '');
          return phone && target && phone === target;
        })
        .map((item) => formatApiMessage(item))
        .filter(Boolean);
    }

    const sortedDesc = [...sourceMessages].sort(
      (a, b) => new Date(b.createdAt || b.timestamp || 0) - new Date(a.createdAt || a.timestamp || 0)
    );

    const startIndex = cursor
      ? Math.max(
          0,
          sortedDesc.findIndex((entry) => String(entry.id) === String(cursor)) + 1
        )
      : 0;

    const page = sortedDesc.slice(startIndex, startIndex + limit);
    const nextCursor =
      startIndex + limit < sortedDesc.length && page.length > 0
        ? page[page.length - 1].id
        : null;

    return res.status(200).json({
      messages: page.reverse(),
      nextCursor,
    });
  }

  if (store?.databaseEnabled) {
    try {
      const messages = await messageRepository.listRecentMessages(limit, companyId);
      if (!requestedSessionId) {
        return res.status(200).json(messages);
      }

      const filteredBySession = messages.filter(
        (item) => String(item.sessionId || sessionManager.DEFAULT_SESSION) === requestedSessionId
      );

      return res.status(200).json(filteredBySession);
    } catch (error) {
      console.error('[API] Failed to list recent messages from DB:', error.message || error);
    }
  }

  const fallbackMessages = Array.isArray(store?.messages)
    ? store.messages
        .filter(item => String(item.companyId || item.company_id || '') === companyId)
        .filter((item) => (
          requestedSessionId
            ? String(item.sessionId || sessionManager.DEFAULT_SESSION) === requestedSessionId
            : true
        ))
        .slice(-limit)
        .map((item) => formatApiMessage(item))
        .filter(Boolean)
    : [];

  return res.status(200).json(fallbackMessages);
}

async function getMessagesByConversationId(req, res) {
  const { conversationId } = req.params;
  const store = getStore(req);
  const limit = Math.max(1, Math.min(Number(req.query?.limit) || 50, 200));
  const before = typeof req.query?.before === 'string' ? req.query.before : undefined;
  const beforeId = typeof req.query?.beforeId === 'string' ? req.query.beforeId : undefined;
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });

  try {
    if (store?.databaseEnabled) {
      const messages = await messageRepository.getMessagesByConversation(conversationId, { limit, before, beforeId, companyId: req.authTenantId });
      const sortedMessages = normalizeMessagesForApi(messages);

      return res.status(200).json(Array.isArray(sortedMessages) ? sortedMessages : []);
    }

    const memoryList = Array.isArray(store?.messages)
      ? store.messages
          .filter(item => String(item.companyId || item.company_id || '') === req.authTenantId)
          .filter((entry) => String(entry?.conversationId || '') === String(conversationId || ''))
          .filter((entry) => {
            if (!before) return true;
            const timestamp = new Date(String(entry?.createdAt || entry?.timestamp || ''));
            return !Number.isNaN(timestamp.getTime()) && timestamp.getTime() < new Date(before).getTime();
          })
          .sort((a, b) => new Date(String(b?.createdAt || b?.timestamp || '')).getTime() - new Date(String(a?.createdAt || a?.timestamp || '')).getTime())
          .slice(0, limit)
          .map((entry) => formatApiMessage(entry))
          .filter(Boolean)
          .reverse()
      : [];

    return res.status(200).json(normalizeMessagesForApi(memoryList));
  } catch (error) {
    const safeFallback = Array.isArray(store?.messages)
      ? store.messages
          .filter(item => String(item.companyId || item.company_id || '') === req.authTenantId)
          .filter((entry) => String(entry?.conversationId || '') === String(conversationId || ''))
          .map((entry) => formatApiMessage(entry))
          .filter(Boolean)
      : [];

    return res.status(200).json(normalizeMessagesForApi(safeFallback));
  }
}

async function createMessage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  let context;
  try { context = await resolveOutboundContext(req, { requireConnected: false }); }
  catch (error) { return res.status(error.status || 503).json({ success: false, error: error.status ? error.message : 'Não foi possível validar a mensagem.' }); }
  if (req.body?.mediaPath) {
    try {
      const mediaService = require('../../../services/enterprise/media-service');
      if (!await mediaService.canAccessMedia(req.body.mediaPath, req.authTenantId)) return res.status(403).json({ error: 'Arquivo não pertence à empresa autenticada.' });
    } catch { return res.status(403).json({ error: 'Arquivo de mídia inválido.' }); }
  }
  const {
    body,
    conversationId,
    direction,
    from,
    mediaPath = null,
    mediaType = null,
    name,
    phone,
    sessionId,
    timestamp,
  } = req.body || {};
  const store = getStore(req);
  const requestedSessionId = getRequestedSessionId(req);
  const normalizedPhone = whatsappService.normalizePhone(phone || from);
  const resolvedText = body || req.body?.text || '';

  if (!normalizedPhone || (!resolvedText && !mediaType)) {
    return res.status(400).json({
      error: 'The field phone and at least one of body/text or mediaType are required.',
    });
  }

  if (!store.databaseEnabled) {
    const fallbackConversationId = String(conversationId || `chat-${normalizedPhone}`);
    const fallbackMessage = {
      id: randomUUID(),
      companyId: req.authTenantId,
      conversationId: fallbackConversationId,
      content: String(resolvedText || ''),
      createdAt: Date.now(),
      fromMe: direction === 'outbound',
      mediaPath,
      mediaType,
      phone: normalizedPhone,
      sessionId: sessionId || requestedSessionId || sessionManager.DEFAULT_SESSION,
      status: direction === 'outbound' ? 'sent' : 'received',
      timestamp: timestamp ? new Date(timestamp).toISOString() : new Date().toISOString(),
      type: mediaType || 'text',
      url: buildMediaUrl(mediaPath || '') || null,
    };

    if (!Array.isArray(store.messages)) {
      store.messages = [];
    }

    store.messages.push(fallbackMessage);

    return res.status(200).json({
      message: formatApiMessage(fallbackMessage),
      success: true,
    });
  }

  try {
    let result;

    if (direction === 'outbound') {
      result = await registerOutgoingMessage(store, {
        companyId: req.authTenantId,
        contactId: req.body?.contactId,
        conversationId,
        mediaPath,
        mediaType,
        name: name || normalizedPhone,
        phone: normalizedPhone,
        sessionId: context.targetSessionName,
        source: 'human',
        text: resolvedText,
      });
    } else {
      result = await registerIncomingMessage(store, {
        companyId: req.authTenantId,
        conversationId,
        externalMessageId: req.body?.id || null,
        mediaPath,
        mediaType,
        name: name || normalizedPhone,
        phone: normalizedPhone,
        sessionId: context.targetSessionName,
        text: resolvedText,
        timestamp: timestamp ? new Date(timestamp).toISOString() : new Date().toISOString(),
      });
    }

    const apiMessage = formatApiMessage(result?.message);

    if (!apiMessage) {
      return res.status(500).json({
        error: 'Failed to persist message.',
      });
    }

    emitInboxRealtimeEvent(req, apiMessage);

    return res.status(200).json({
      message: apiMessage,
      success: true,
    });
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Failed to persist message.',
      success: false,
    });
  }
}

/**
 * GET /chats
 * Returns the list of recent chat contacts from the in-memory store (falls back to conversations DB).
 */
async function getChats(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const store = getStore(req);
  const requestedSessionId = getRequestedSessionId(req);

  // Try DB first when enabled
  if (store?.databaseEnabled) {
    try {
      const dbConversations = await conversationRepository.listConversations(
        req.authTenantId,
        Number(req.query?.limit) || 50,
        {
          sessionId: requestedSessionId,
        }
      );

      return res.status(200).json(Array.isArray(dbConversations) ? dbConversations : []);
    } catch (_err) {
      // fall through to memory store
    }
  }

  // Return from in-memory store
  const memChats = messageStore
    .getChats()
    .filter(chat => String(chat.companyId || chat.company_id || '') === req.authTenantId)
    .filter((chat) => String(chat.sessionId || sessionManager.DEFAULT_SESSION) === requestedSessionId);
  const normalized = memChats.map((chat) => ({
    id: chat.id,
    contactName: chat.name,
    lastMessage: chat.lastMessage,
    lastMessageType: 'text',
    phone: chat.phone,
    sessionId: chat.sessionId,
    status: 'open',
    tags: [],
    unread: chat.unread || 0,
    updatedAt: chat.lastMessageTimestamp || new Date().toISOString(),
  }));

  return res.status(200).json(normalized);
}

/**
 * GET /chats/:chatId/messages
 * Returns messages for a chatId (phone) from in-memory store (with DB fallback).
 */
async function getMessagesByChatId(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const { chatId } = req.params;
  const store = getStore(req);
  const requestedSessionId = getRequestedSessionId(req);
  const companyId = req.authTenantId;

  try {
    const messages = await loadMessagesForChat({
      chatId,
      companyId,
      sessionId: requestedSessionId,
      store,
    });

    return res.status(200).json(messages);
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Failed to fetch chat messages.',
    });
  }
}

async function deleteMessage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const { messageId } = req.params;
  const deleteScope = req.body?.scope === 'everyone' ? 'everyone' : 'local';
  const store = getStore(req);

  try {
    const existing = store?.databaseEnabled
      ? await messageRepository.findById(messageId, req.authTenantId)
      : Array.isArray(store?.messages)
        ? store.messages.find((entry) => String(entry?.id) === String(messageId) && String(entry.companyId || entry.company_id || '') === req.authTenantId)
        : null;

    if (!existing) {
      return res.status(404).json({ error: 'Message not found.' });
    }

    let revokedOnWhatsApp = false;
    if (deleteScope === 'everyone' && (!existing.fromMe || !existing.whatsappMessageId)) {
      return res.status(422).json({
        code: 'WHATSAPP_REVOKE_UNAVAILABLE',
        error: 'Esta mensagem nao pode mais ser apagada para todos.',
        success: false,
      });
    }

    if (deleteScope === 'everyone') {
      const context = await resolveOutboundContext({ ...req, body: { conversationId: existing.conversationId, sessionId: existing.sessionId, phone: existing.phone } });
      const sock = context.session?.sock;
      if (!sock) {
        return res.status(409).json({
          code: 'WHATSAPP_SESSION_OFFLINE',
          error: 'Nao foi possivel apagar para todos: a sessao do WhatsApp esta offline.',
          success: false,
        });
      }

      const remoteJid = existing.remoteJid || whatsappService.ensureWhatsAppJid(existing.phone);
      try {
        await sock.sendMessage(remoteJid, {
          delete: {
            remoteJid,
            fromMe: true,
            id: existing.whatsappMessageId,
            ...(existing.participantJid ? { participant: existing.participantJid } : {}),
          },
        });
        revokedOnWhatsApp = true;
      } catch (revokeError) {
        console.error('[MESSAGE-DELETE] WhatsApp revoke failed:', revokeError?.message || revokeError);
        return res.status(502).json({
          code: 'WHATSAPP_REVOKE_FAILED',
          error: 'O WhatsApp nao confirmou a exclusao para todos.',
          success: false,
        });
      }
    }

    if (store?.databaseEnabled) {
      await messageRepository.deleteById(messageId, req.authTenantId);
    } else if (Array.isArray(store?.messages)) {
      store.messages = store.messages.filter((entry) => String(entry?.id) !== String(messageId));
    }

    emitSocketEvent(req, 'message_deleted', {
      messageId: String(messageId),
      conversationId: existing.conversationId || existing.chatId || null,
    });

    return res.status(200).json({
      success: true,
      messageId: String(messageId),
      revokedOnWhatsApp,
      scope: deleteScope,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to delete message.' });
  }
}

async function forwardMessage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const { messageId } = req.params;
  const { phone, conversationId, sessionId } = req.body || {};
  const store = getStore(req);

  if (!phone) {
    return res.status(400).json({ error: 'The field phone is required.' });
  }

  try {
    const existing = store?.databaseEnabled
      ? await messageRepository.findById(messageId, req.authTenantId)
      : Array.isArray(store?.messages)
        ? store.messages.find((entry) => String(entry?.id) === String(messageId) && String(entry.companyId || entry.company_id || '') === req.authTenantId)
        : null;

    if (!existing) {
      return res.status(404).json({ error: 'Message not found.' });
    }

    req.body = {
      chatId: phone,
      phone,
      text: existing.content || existing.text || '',
      mediaPath: existing.mediaPath || null,
      mediaType: existing.mediaType || null,
      type: existing.mediaType || null,
      caption: existing.content || existing.text || '',
      requestId: req.body?.requestId,
      conversationId: conversationId || undefined,
      sessionId: sessionId || existing.sessionId || undefined,
      message: existing.content || existing.text || '',
    };

    return existing.mediaType ? sendMedia(req, res) : sendMessage(req, res);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to forward message.' });
  }
}

async function listStickers(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  const store = getStore(req);
  try {
    const enterpriseMediaService = require('../../../services/enterprise/media-service');
    const tenantId = enterpriseMediaService.normalizeTenantId(req.authTenantId);
    
    // Path: storage/media/<tenantId>/stickers
    const MEDIA_ROOT = path.resolve(__dirname, '../../../../storage/media');
    const stickersDir = path.join(MEDIA_ROOT, tenantId, 'stickers');
    
    const urls = new Set();
    const { existsSync } = require('fs');
    
    // 1. Read from local directory if it exists
    if (existsSync(stickersDir)) {
      const files = await fs.readdir(stickersDir);
      for (const file of files) {
        if (file.endsWith('.webp')) {
          urls.add(`/media/${tenantId}/stickers/${file}`);
        }
      }
    }
    
    // 2. Query from database if enabled
    if (store.databaseEnabled) {
      const dbResult = await dbQuery(
        `SELECT DISTINCT media_path FROM messages WHERE message_type = 'sticker' AND media_path IS NOT NULL AND company_id = $1`,
        [tenantId]
      );
      for (const row of dbResult.rows) {
        if (row.media_path) {
          urls.add(row.media_path);
        }
      }
    }
    
    const stickers = Array.from(urls).map(url => {
      const parts = url.split('/');
      const id = parts[parts.length - 1];
      return {
        id,
        url,
        name: id
      };
    });
    
    return res.status(200).json({ stickers, success: true });
  } catch (error) {
    console.error('[STICKERS] Failed to list stickers:', error);
    return res.status(500).json({ error: error.message || 'Failed to list stickers', success: false });
  }
}

module.exports = {
  createMessage,
  deleteMessage,
  extractIncomingMessage: whatsappService.extractIncomingMessage,
  forwardMessage,
  getChats,
  getMessagesByChatId,
  getMessagesByConversationId,
  getMessagesByPhone,
  listMessages,
  receiveMessage,
  registerIncomingMessage,
  registerOutgoingMessage,
  sendMedia,
  sendMessage,
  listStickers,
};
