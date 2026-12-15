/**
 * Campaign Dispatch Engine — Real message dispatch with anti-ban, throttle, and retry.
 *
 * Features:
 * - Queue-based dispatch per campaign
 * - Random delays between messages (anti-ban)
 * - Typing simulation before send
 * - Session affinity (campaign → session)
 * - Pause/resume per campaign
 * - Progress tracking via WebSocket
 * - Retry failed messages with backoff
 * - Warmup mode (gradual ramp-up)
 * - Rate limiting per session
 * - PostgreSQL persistence via campaignRepository
 */

const campaignRepository = require('../src/data/repositories/campaignRepository');
const sessionManager = require('./sessionManager');
const backpressureController = require('./backpressureController');
const whatsappService = require('./whatsappService');
const conversationRepository = require('../src/data/repositories/conversationRepository');
const { normalizePhone } = require('./whatsapp/shared/identifiers');

const DEFAULT_COMPANY_ID = String(process.env.DEFAULT_COMPANY_ID || 'default').trim();

// ─── Active Campaign State ───
const activeCampaigns = new Map(); // campaignId → CampaignState

/**
 * @typedef {Object} CampaignState
 * @property {string} id
 * @property {string} status - queued|running|paused|completed|failed|cancelled
 * @property {Array} pendingQueue - contacts waiting to be processed
 * @property {Array} sentQueue - successfully sent
 * @property {Array} failedQueue - failed to send
 * @property {number} currentIndex
 * @property {NodeJS.Timeout|null} dispatchTimer
 * @property {boolean} processing
 * @property {Object} settings
 * @property {Object} metrics
 * @property {string} sessionId
 */

function normalizeCampaignDelayMs(val, fallbackMs) {
  if (val === undefined || val === null || val === '') return fallbackMs;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return fallbackMs;
  if (num <= 300) return Math.round(num * 1000);
  return Math.round(num);
}

function campaignContactKey(contact) {
  return String(contact?.id || contact?.phone || contact?.remoteJid || contact || '');
}

function createCampaignState(campaign) {
  const contacts = Array.isArray(campaign.selectedContacts) ? campaign.selectedContacts : [];
  const settings = campaign.settings || {};

  // Human cadence target: ~100-130s average per contact (~115s for 61 leads over 2h)
  const intervalMs = normalizeCampaignDelayMs(
    settings.intervalSeconds ?? settings.intervalMs,
    115000
  );

  // Random delay between contacts: default 85s to 140s
  const randomDelayMin = settings.randomDelayMin !== undefined
    ? normalizeCampaignDelayMs(settings.randomDelayMin, 85000)
    : Math.max(3000, Math.round(intervalMs * 0.8));

  let randomDelayMax = settings.randomDelayMax !== undefined
    ? normalizeCampaignDelayMs(settings.randomDelayMax, 140000)
    : Math.max(randomDelayMin, Math.round(intervalMs * 1.2));

  if (randomDelayMax < randomDelayMin) {
    randomDelayMax = randomDelayMin;
  }

  // Typing delay with WhatsApp presence: 6 to 12s
  const typingDelayMinMs = normalizeCampaignDelayMs(
    settings.typingDelayMinSeconds ?? settings.typingDelayMin ?? (settings.typingDelaySeconds ? Number(settings.typingDelaySeconds) * 0.75 : null),
    6000
  );

  let typingDelayMaxMs = normalizeCampaignDelayMs(
    settings.typingDelayMaxSeconds ?? settings.typingDelayMax ?? (settings.typingDelaySeconds ? Number(settings.typingDelaySeconds) * 1.35 : null),
    12000
  );

  if (typingDelayMaxMs < typingDelayMinMs) {
    typingDelayMaxMs = typingDelayMinMs;
  }

  // Human attendant breaks: pause every 6 to 8 messages for 2.5 to 4 minutes (150s - 240s)
  const pauseEveryMin = Math.max(1, Number(settings.pauseEveryMin) || (settings.pauseEvery ? Math.max(1, Number(settings.pauseEvery) - 1) : 6));
  const pauseEveryMax = Math.max(pauseEveryMin, Number(settings.pauseEveryMax) || (settings.pauseEvery ? Math.max(pauseEveryMin, Number(settings.pauseEvery) + 1) : 8));
  const pauseEvery = Number(settings.pauseEvery) || Math.round((pauseEveryMin + pauseEveryMax) / 2);

  const pauseMinMs = normalizeCampaignDelayMs(
    settings.pauseMinSeconds ?? settings.pauseMin ?? (settings.pauseSeconds ? Number(settings.pauseSeconds) * 0.8 : null),
    150000
  );

  let pauseMaxMs = normalizeCampaignDelayMs(
    settings.pauseMaxSeconds ?? settings.pauseMax ?? (settings.pauseSeconds ? Number(settings.pauseSeconds) * 1.25 : null),
    240000
  );

  if (pauseMaxMs < pauseMinMs) {
    pauseMaxMs = pauseMinMs;
  }

  const initialPauseThreshold = Math.floor(Math.random() * (pauseEveryMax - pauseEveryMin + 1)) + pauseEveryMin;

  const queueData = campaign.queue || {};
  const sentContactIds = Array.isArray(queueData.sentContactIds) ? queueData.sentContactIds : [];
  const sentSet = new Set(sentContactIds.map(String));
  const cancelledContactIds = Array.isArray(queueData.cancelledContactIds) ? queueData.cancelledContactIds.map(String) : [];
  const cancelledSet = new Set(cancelledContactIds);
  const sessionResumedContactIds = Array.isArray(queueData.sessionResumedContactIds) ? queueData.sessionResumedContactIds.map(String) : [];
  const sessionResumedSet = new Set(sessionResumedContactIds);
  const pendingQueue = contacts.filter((c) => {
    const key = campaignContactKey(c);
    return !sentSet.has(key) && !cancelledSet.has(key)
      && (queueData.pausedBySession !== true || sessionResumedSet.has(key));
  });

  return {
    id: campaign.id,
    name: campaign.name || 'Unnamed',
    status: 'queued',
    pendingQueue,
    cancelledContactIds,
    sessionResumedContactIds,
    sessionPaused: queueData.pausedBySession === true,
    sentQueue: sentContactIds.map((id) => ({ contact: { id }, at: new Date().toISOString() })),
    failedQueue: [],
    retryQueue: [],
    currentIndex: sentContactIds.length,
    dispatchTimer: null,
    processing: false,
    nextPauseThreshold: initialPauseThreshold,
    sessionId: settings.sessionId || null,
    tags: Array.isArray(campaign.tags)
      ? campaign.tags
      : (Array.isArray(settings.tags)
        ? settings.tags
        : (typeof settings.tags === 'string'
          ? settings.tags.split(',').map((t) => t.trim()).filter(Boolean)
          : (typeof campaign.tags === 'string'
            ? campaign.tags.split(',').map((t) => t.trim()).filter(Boolean)
            : []))),
    messages: Array.isArray(campaign.messages) ? campaign.messages : [],
    flowId: settings.flowId || null,
    settings: {
      intervalMs,
      intervalSeconds: Math.round(intervalMs / 1000),
      randomDelayMin,
      randomDelayMax,
      typingDelayMinMs,
      typingDelayMaxMs,
      typingDelayMs: Math.round((typingDelayMinMs + typingDelayMaxMs) / 2),
      pauseEvery,
      pauseEveryMin,
      pauseEveryMax,
      pauseMinMs,
      pauseMaxMs,
      pauseMs: Math.round((pauseMinMs + pauseMaxMs) / 2),
      maxRetries: Math.max(1, Number(settings.maxRetries) || 3),
      warmupMessages: settings.warmupMessages !== undefined ? Math.max(0, Number(settings.warmupMessages)) : 0,
      warmupDelayMultiplier: Number(settings.warmupDelayMultiplier) || 1.5,
      dailyLimit: settings.dailyLimit ? Number(settings.dailyLimit) : null,
      hourlyLimit: settings.hourlyLimit ? Number(settings.hourlyLimit) : null,
      enableAIPostDispatch: Boolean(settings.enableAIPostDispatch),
      aiSetup: settings.aiSetup || {},
    },
    metrics: {
      total: contacts.length,
      sent: Number(queueData.sent) || sentContactIds.length,
      failed: Number(queueData.failed) || 0,
      retried: 0,
      startedAt: campaign.startedAt || null,
      completedAt: campaign.completedAt || null,
      avgDeliveryMs: 0,
      totalDeliveryMs: 0,
    },
    companyId: campaign.companyId || DEFAULT_COMPANY_ID,
  };
}

// ─── Dispatch Logic ───

function isCampaignSessionConnected(session, allowSessionPause = false) {
  if (!session) return false;
  const status = String(session.status || '').toLowerCase();
  const isConnected = status === 'connected' || Boolean(session.sock);
  return Boolean(
    isConnected &&
    session.systemConnected !== false &&
    (session.automationPaused !== true || allowSessionPause)
  );
}

function resolveCampaignSession(preferredSessionId, companyId, allowSessionPause = false) {
  const belongsToCompany = (s) => {
    if (!s) return false;
    if (!s.companyId || !companyId || s.companyId === 'default' || companyId === 'default') return true;
    return String(s.companyId) === String(companyId);
  };

  if (preferredSessionId) {
    const preferred = sessionManager.getSession(preferredSessionId);
    if (preferred && isCampaignSessionConnected(preferred, allowSessionPause) && belongsToCompany(preferred)) {
      return preferred;
    }
  }

  // Fallback to any connected session
  const allSessions = sessionManager.listSessions ? sessionManager.listSessions() : [];
  for (const info of allSessions) {
    const sid = info.sessionId || info.id || info.sessionName;
    if (!sid) continue;
    const sess = sessionManager.getSession(sid);
    if (sess && isCampaignSessionConnected(sess, allowSessionPause) && belongsToCompany(sess)) {
      return sess;
    }
  }

  // Default fallback to 'main'
  const mainSession = sessionManager.getSession('main');
  if (mainSession && isCampaignSessionConnected(mainSession, allowSessionPause) && belongsToCompany(mainSession)) {
    return mainSession;
  }

  return null;
}

function getCampaignTypingDelay(state, messageContent = '') {
  const minMs = state.settings.typingDelayMinMs || 6000;
  const maxMs = state.settings.typingDelayMaxMs || 12000;

  if (maxMs <= minMs) return minMs;

  const rawText = typeof messageContent === 'string'
    ? messageContent
    : (messageContent?.text || messageContent?.caption || messageContent?.content || '');
  const textLen = typeof rawText === 'string' ? rawText.length : 0;
  if (textLen > 0) {
    const charDelay = textLen * 40;
    const clamped = Math.min(maxMs, Math.max(minMs, charDelay));
    const jitter = Math.floor(Math.random() * 2000) - 1000;
    const candidate = clamped + jitter;
    if (Number.isFinite(candidate)) {
      return Math.min(maxMs, Math.max(minMs, candidate));
    }
  }

  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

function getRandomDelay(state) {
  const { randomDelayMin, randomDelayMax, warmupMessages, warmupDelayMultiplier } = state.settings;
  const min = Math.max(1000, Number(randomDelayMin) || 1000);
  const max = Math.max(min, Number(randomDelayMax) || min);
  const base = Math.floor(Math.random() * (max - min + 1)) + min;

  // Warmup: first N messages use longer delays
  if (warmupMessages > 0 && state.metrics.sent < warmupMessages) {
    return Math.round(base * (warmupDelayMultiplier || 1.5));
  }

  return base;
}

function normalizeCampaignMessage(rawMessage) {
  if (typeof rawMessage === 'string') {
    return { type: 'text', content: rawMessage };
  }

  if (!rawMessage || typeof rawMessage !== 'object') {
    return null;
  }

  const type = String(rawMessage.type || rawMessage.mediaType || 'text').toLowerCase();
  const content = rawMessage.text || rawMessage.content || rawMessage.caption || '';
  const mediaPath = rawMessage.mediaPath || rawMessage.mediaUrl || rawMessage.url || rawMessage.file || null;

  return {
    ...rawMessage,
    type,
    content: String(content || ''),
    mediaPath,
  };
}

function selectMessageForContact(state, contact) {
  if (contact && typeof contact === 'object' && contact.customMessage) {
    return normalizeCampaignMessage(contact.customMessage);
  }
  if (!state.messages.length) return null;
  const idx = Math.max(0, state.currentIndex - 1) % state.messages.length;
  return normalizeCampaignMessage(state.messages[idx]);
}

function normalizeCampaignMediaType(type) {
  const normalized = String(type || '').toLowerCase();
  if (normalized === 'file' || normalized === 'pdf' || normalized === 'document') return 'document';
  if (['image', 'video', 'audio', 'sticker'].includes(normalized)) return normalized;
  return null;
}

function isMediaCampaignMessage(message) {
  return Boolean(normalizeCampaignMediaType(message?.type));
}

async function resolveContactDestination(contact, state) {
  let phone = contact?.phone || contact?.number || contact?.remoteJid || String(contact || '');
  if (!phone) return null;

  // 1. If it's already a valid Brazilian phone (e.g. 55319...)
  const cleanDigits = String(phone).replace(/\D/g, '');
  if (cleanDigits.startsWith('55') && cleanDigits.length >= 12 && cleanDigits.length <= 13) {
    return `${cleanDigits}@s.whatsapp.net`;
  }

  // 2. If it's an LID or raw digits, check if the lead or conversation in DB has real phone
  if (contact?.conversationId) {
    try {
      const { query } = require('../src/infrastructure/config/database');
      const convRes = await query(
        `SELECT l.phone, c.remote_jid 
         FROM conversations c 
         LEFT JOIN leads l ON l.id = c.lead_id 
         WHERE c.id = $1 LIMIT 1`,
        [contact.conversationId]
      );
      const leadPhone = String(convRes.rows[0]?.phone || '').replace(/\D/g, '');
      if (leadPhone.startsWith('55') && leadPhone.length >= 12 && leadPhone.length <= 13) {
        return `${leadPhone}@s.whatsapp.net`;
      }
    } catch (_) {}
  }

  // 3. Check whatsapp_lid_mappings table via lidMapper
  try {
    const lidMapper = require('./whatsapp/shared/lidMapper');
    const mappedPhone = await lidMapper.getPhoneForLid(cleanDigits);
    if (mappedPhone) {
      const cleanMapped = String(mappedPhone).replace(/\D/g, '');
      if (cleanMapped.startsWith('55')) {
        return `${cleanMapped}@s.whatsapp.net`;
      }
    }
  } catch (_) {}

  // 4. Fallback to format with ensureWhatsAppJid
  try {
    return whatsappService.ensureWhatsAppJid(phone);
  } catch (_) {
    return phone;
  }
}

async function dispatchSingleMessage(state, contact, io) {
  const phone = contact?.phone || contact?.number || String(contact || '');
  if (!phone) {
    state.failedQueue.push({ contact, error: 'no_phone', at: new Date().toISOString() });
    state.metrics.failed += 1;
    return { success: false, error: 'no_phone' };
  }

  // If flowId was specified, execute flow steps via outboundQueueService.
  if (state.flowId) {
    try {
      const quickReplyService = require('./quickReplyService');
      const allReplies = await quickReplyService.listQuickReplies({ companyId: state.companyId });
      const flow = allReplies.find((item) => item.id === state.flowId);

      if (!flow) {
        throw new Error(`Flow ${state.flowId} not found`);
      }

      const outboundQueueService = require('./outboundQueueService');
      let cumulativeDelayMs = 0;
      const now = Date.now();

      const steps = (Array.isArray(flow.steps) && flow.steps.length > 0)
        ? flow.steps
        : (Array.isArray(flow.items) && flow.items.length > 0 ? flow.items : []);

      if (steps.length === 0) {
        throw new Error(`Flow ${state.flowId} has no steps or items to dispatch`);
      }

      const destination = await resolveContactDestination(contact, state);
      const targetPhone = destination || phone;

      for (const step of steps) {
        cumulativeDelayMs += Number(step.delayMs || step.delay || 0);
        const scheduledTime = new Date(now + cumulativeDelayMs).toISOString();

        const itemPayload = {
          phone: targetPhone,
          sessionId: state.sessionId || 'main',
          companyId: state.companyId || 'default',
          text: step.type === 'text' ? (step.value || step.content || step.text || '') : (step.caption || ''),
          mediaType: step.type !== 'text' ? step.type : undefined,
          mediaPath: step.type !== 'text' ? (step.value || step.mediaPath || step.mediaUrl) : undefined,
          fileName: step.filename || step.fileName,
          nextAttemptAt: scheduledTime,
          metadata: {
            campaignId: state.id,
            flowId: flow.id,
            stepId: step.id,
            isFlowStep: true,
            source: 'campaign_flow',
          },
          actions: step.actions,
        };
        if (state.allowSessionResume === true) {
          await outboundQueueService.enqueueReviewed(itemPayload);
        } else {
          await outboundQueueService.enqueue(itemPayload);
        }
      }

      const deliveryMs = 0;
      state.sentQueue.push({
        contact,
        phone,
        deliveryMs,
        at: new Date().toISOString(),
      });
      state.metrics.sent += 1;
      return { success: true, deliveryMs };
    } catch (err) {
      state.failedQueue.push({
        contact,
        phone,
        error: err?.message || String(err),
        at: new Date().toISOString(),
      });
      state.metrics.failed += 1;
      return { success: false, error: err?.message || String(err) };
    }
  }

  const campaignMessage = selectMessageForContact(state, contact);
  if (!campaignMessage || (!campaignMessage.content && !campaignMessage.mediaPath)) {
    state.failedQueue.push({ contact, error: 'no_message', at: new Date().toISOString() });
    state.metrics.failed += 1;
    return { success: false, error: 'no_message' };
  }

  // Check backpressure
  if (!backpressureController.shouldProcessOutbound()) {
    contact._backpressureRetries = (contact._backpressureRetries || 0) + 1;
    if (contact._backpressureRetries <= 5) {
      console.warn(`[CampaignEngine] Backpressure active for ${phone}, retrying (attempt ${contact._backpressureRetries}/5)...`);
      return { success: false, error: 'backpressure', retry: true };
    }
    state.failedQueue.push({ contact, phone, error: 'backpressure_exhausted', at: new Date().toISOString() });
    state.metrics.failed += 1;
    return { success: false, error: 'backpressure_exhausted' };
  }

  const startTime = Date.now();

  try {
    // Simulate typing delay
    const session = resolveCampaignSession(state.sessionId, state.companyId, state.allowSessionResume === true);

    if (!session?.sock) {
      contact._sessionRetries = (contact._sessionRetries || 0) + 1;
      if (contact._sessionRetries <= (state.settings.maxRetries || 3)) {
        console.warn(`[CampaignEngine] Session not ready for ${phone}, retrying in 5s (attempt ${contact._sessionRetries}/${state.settings.maxRetries || 3})...`);
        return { success: false, error: 'no_session', retry: true };
      }
      state.failedQueue.push({ contact, phone, error: 'no_session', at: new Date().toISOString() });
      state.metrics.failed += 1;
      return { success: false, error: 'no_session' };
    }

    // Check company business hours (default 08:00 - 18:00) unless allowOutsideHours is true
    if (!state.settings.allowOutsideHours && !state.settings.forceDispatch) {
      const now = new Date();
      const options = { timeZone: 'America/Sao_Paulo', hour12: false, hour: '2-digit', minute: '2-digit' };
      let hour = now.getHours();
      let minute = now.getMinutes();
      try {
        const parts = new Intl.DateTimeFormat('pt-BR', options).formatToParts(now);
        hour = Number(parts.find(p => p.type === 'hour')?.value ?? hour);
        minute = Number(parts.find(p => p.type === 'minute')?.value ?? minute);
      } catch (_) {}

      const startHour = Number(state.settings.businessHoursStart ?? 8);
      const endHour = Number(state.settings.businessHoursEnd ?? 18);
      const currentMinutes = hour * 60 + minute;
      const startMinutes = startHour * 60;
      const endMinutes = endHour * 60;

      if (currentMinutes < startMinutes || currentMinutes >= endMinutes) {
        console.warn(`[CampaignEngine] Disparo pausado fora do horário comercial (${hour}:${minute} fora de ${startHour}:00-${endHour}:00). Campanha: ${state.name} (${state.id})`);
        state.status = 'paused';
        saveCampaignState(state);
        emitCampaignProgress(state);
        throw new Error(`Envio pausado: horário atual (${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}) fora do horário comercial da empresa (${String(startHour).padStart(2, '0')}:00 às ${String(endHour).padStart(2, '0')}:00). Requer consentimento ou ajuste para o próximo horário útil.`);
      }
    }

    // Check hourly and daily limits if set
    if (state.settings.dailyLimit || state.settings.hourlyLimit) {
      const { query } = require('../src/infrastructure/config/database');
      const sessionId = session.id || state.sessionId || 'main';
      
      if (state.settings.hourlyLimit) {
        const { rows } = await query(
          `SELECT COUNT(*) FROM messages WHERE session_id = $1 AND from_me = TRUE AND created_at > NOW() - INTERVAL '1 hour'`,
          [sessionId]
        );
        const sentInLastHour = Number(rows[0]?.count || 0);
        if (sentInLastHour >= state.settings.hourlyLimit) {
          throw new Error(`Limite de envios por hora atingido para a conexão (${state.settings.hourlyLimit} msgs/hora)`);
        }
      }
      
      if (state.settings.dailyLimit) {
        const { rows } = await query(
          `SELECT COUNT(*) FROM messages WHERE session_id = $1 AND from_me = TRUE AND created_at > NOW() - INTERVAL '24 hours'`,
          [sessionId]
        );
        const sentInLastDay = Number(rows[0]?.count || 0);
        if (sentInLastDay >= state.settings.dailyLimit) {
          throw new Error(`Limite de envios diário atingido para a conexão (${state.settings.dailyLimit} msgs/dia)`);
        }
      }
    }

    const resolvedDestination = await resolveContactDestination(contact, state);
    const jid = resolvedDestination || whatsappService.ensureWhatsAppJid(phone);
    const targetPhone = jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : phone;

    await session.sock.presenceSubscribe(jid).catch(() => {});
    const messageVariationEngine = require('./messageVariationEngine');
    const variedMessage = messageVariationEngine.processCampaignMessage(
      campaignMessage.content || campaignMessage.caption || campaignMessage.text || '',
      contact,
      { autoVariations: true }
    );
    const textToSend = variedMessage.text || campaignMessage.content;

    const dynamicTypingMs = getCampaignTypingDelay(state, textToSend);
    await interruptibleSleep(dynamicTypingMs, state);
    const currentSession = sessionManager.getSession(state.sessionId);
    if (!currentSession?.sock || currentSession.sock !== session.sock
      || String(currentSession.status || '').toLowerCase() !== 'connected'
      || currentSession.systemConnected === false
      || (currentSession.automationPaused === true && state.allowSessionResume !== true)
      || String(currentSession.companyId || '') !== String(state.companyId || '')) {
      throw new Error('WhatsApp session changed or disconnected before campaign delivery.');
    }
    const beforeSend = async () => {
      const latestSession = sessionManager.getSession(state.sessionId);
      const allowed = Boolean(latestSession?.sock === session.sock
        && String(latestSession.status || '').toLowerCase() === 'connected'
        && latestSession.systemConnected !== false
        && (latestSession.automationPaused !== true || state.allowSessionResume === true)
        && String(latestSession.companyId || '') === String(state.companyId || ''));
      return { allowed, reason: allowed ? undefined : 'session_disconnected' };
    };
    let sendResult;
    if (isMediaCampaignMessage(campaignMessage)) {
      const mediaType = normalizeCampaignMediaType(campaignMessage.type);
      const mediaPath = campaignMessage.mediaPath || campaignMessage.content;
      if (!mediaPath) {
        throw new Error('Campaign media message is missing mediaPath/mediaUrl/content.');
      }
      sendResult = await whatsappService.sendMediaMessage(session.sock, jid, mediaType, mediaPath, {
        caption: textToSend || campaignMessage.caption || campaignMessage.text || '',
        fileName: campaignMessage.fileName || campaignMessage.filename,
        mimetype: campaignMessage.mimetype,
        ptt: campaignMessage.ptt !== false,
        beforeSend,
      });
    } else {
      sendResult = await whatsappService.sendMessage(session.sock, jid, textToSend, { beforeSend });
    }

    // Persist outgoing campaign message to database and update conversation
    try {
      const messageRepository = require('../src/data/repositories/messageRepository');
      let conversation = null;
      if (contact?.conversationId) {
        conversation = await conversationRepository.getConversationById(contact.conversationId, state.companyId).catch(() => null);
      }
      if (!conversation) {
        conversation = await conversationRepository.getConversationByPhone(targetPhone, state.companyId).catch(() => null);
      }
      if (!conversation) {
        conversation = await conversationRepository.createConversation({
          phone: targetPhone,
          companyId: state.companyId,
          sessionId: state.sessionId || 'main',
          remoteJid: jid,
          aiEnabled: true,
          funnelStage: 'ready_to_buy',
          leadTemperature: 'hot',
          tags: ['robo_ativo', 'recuperacao'],
          lastMessage: textToSend,
        });
      }

      if (conversation?.id) {
        const textContent = textToSend || '[mídia]';
        const msgType = campaignMessage.type || 'text';
        const savedMessage = await messageRepository.createMessage({
          conversationId: conversation.id,
          phone: targetPhone,
          text: textContent,
          content: textContent,
          direction: 'outgoing',
          sender: 'campaign',
          type: msgType,
          status: 'sent',
          fromMe: true,
          whatsappMessageId: sendResult?.key?.id,
          remoteJid: jid,
          sessionId: state.sessionId || 'main',
          companyId: state.companyId,
        });

        if (sendResult?.key?.id && savedMessage?.id) {
          const messageAckPipeline = require('./messageAckPipeline');
          messageAckPipeline.registerDbMapping(sendResult.key.id, savedMessage.id);
        }

        const currentTags = Array.isArray(conversation.tags) ? [...conversation.tags] : [];

        // Auto-etiquetamento inteligente derivado do disparo / campanha
        const campaignTags = Array.isArray(state.tags) && state.tags.length > 0 ? [...state.tags] : [];
        if (campaignTags.length === 0 && state.name) {
          const cleanName = state.name
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
          if (cleanName) {
            campaignTags.push(cleanName);
          }
        }

        if (!currentTags.includes('robo_ativo')) currentTags.push('robo_ativo');
        if (!currentTags.includes('recuperacao')) currentTags.push('recuperacao');
        if (!currentTags.includes('followup_ia_ativo')) currentTags.push('followup_ia_ativo');
        if (contact?.algorithmCode && !currentTags.includes(String(contact.algorithmCode).toLowerCase())) {
          currentTags.push(String(contact.algorithmCode).toLowerCase());
        }

        for (const t of campaignTags) {
          const norm = String(t).trim().toLowerCase();
          if (norm && !currentTags.some((c) => String(c).trim().toLowerCase() === norm)) {
            currentTags.push(norm);
          }
        }

        const salesFunnel = require('./salesFunnel');
        const cleanedCampaignTags = salesFunnel.mergeCanonicalLeadTags(currentTags, {
          funnelStage: 'ready_to_buy',
          temperature: 'hot',
        });

        const nowIso = new Date().toISOString();
        await conversationRepository.updateConversationState(conversation.id, {
          lastMessage: textContent,
          lastMessageType: msgType,
          lastMessageAt: nowIso,
          last_message_at: nowIso,
          aiEnabled: true,
          ai_reactivate_at: null,
          funnel_stage: 'ready_to_buy',
          lead_temperature: 'hot',
          tags: cleanedCampaignTags,
        });

        // Sincroniza etiquetas reais com WhatsApp Labels (Baileys) se conectado
        try {
          const labelsSync = require('./whatsapp/labelsSync');
          await labelsSync.syncFunnelStageToWhatsAppLabel({
            companyId: state.companyId || 'default',
            sessionId: state.sessionId || 'main',
            phone: targetPhone,
            funnelStage: 'ready_to_buy',
            io: state.io || io || global.io,
          }).catch(() => {});
          const preferredSession = sessionManager.getSession(state.sessionId || 'main');
          const sock = preferredSession?.sock;
          if (sock) {
            const { query } = require('../src/infrastructure/config/database');
            const labelsRes = await query(
              "SELECT id, name FROM whatsapp_labels WHERE (session_id = $1 OR session_id = 'main') AND deleted = false",
              [state.sessionId || 'main']
            );
            const existingLabels = labelsRes.rows || [];
            for (const lbl of existingLabels) {
              if (cleanedCampaignTags.some((t) => String(t).toLowerCase() === String(lbl.name).toLowerCase())) {
                if (typeof sock.addChatLabel === 'function') {
                  await sock.addChatLabel(jid, String(lbl.id)).catch(() => {});
                } else if (typeof sock.chatModify === 'function') {
                  await sock.chatModify({ addChatLabel: { labelId: String(lbl.id) } }, jid).catch(() => {});
                }
              }
            }
          }
        } catch (labelErr) {
          console.warn('[CampaignEngine] WhatsApp label sync error:', labelErr.message);
        }

        const ioInstance = state.io || io || global.io;
        if (ioInstance) {
          ioInstance.emit('conversation_updated', {
            ...conversation,
            last_message: textContent,
            lastMessage: textContent,
            last_message_at: nowIso,
            lastMessageAt: nowIso,
            updatedAt: nowIso,
            ai_enabled: true,
            tags: currentTags,
          });
          if (savedMessage) {
            ioInstance.emit('message:received', savedMessage);
          }
        }
      }
    } catch (persistErr) {
      console.warn('[CampaignEngine] Failed to persist outbound campaign message:', persistErr.message);
    }

    const deliveryMs = Date.now() - startTime;
    state.sentQueue.push({
      contact,
      phone: targetPhone,
      resolvedJid: jid,
      deliveryMs,
      at: new Date().toISOString(),
    });
    state.metrics.sent += 1;
    state.metrics.totalDeliveryMs += deliveryMs;
    state.metrics.avgDeliveryMs = Math.round(state.metrics.totalDeliveryMs / state.metrics.sent);

    return { success: true, deliveryMs };
  } catch (err) {
    state.failedQueue.push({
      contact,
      phone,
      error: err?.message || String(err),
      at: new Date().toISOString(),
    });
    state.metrics.failed += 1;
    return { success: false, error: err?.message || String(err) };
  }
}

function calculateEstimatedRemainingMs(state) {
  if (!state || !state.pendingQueue) return 0;
  const pendingCount = state.pendingQueue.length;
  if (pendingCount <= 0) return 0;

  const intervalMs = state.settings?.intervalMs || 115000;
  const typingMs = state.settings?.typingDelayMs || 8000;
  const avgContactTime = intervalMs + typingMs;
  const pauseEvery = state.settings?.pauseEvery || 7;
  const pauseMs = state.settings?.pauseMs || 180000;
  const remainingPauses = Math.floor(pendingCount / pauseEvery);

  return (pendingCount * avgContactTime) + (remainingPauses * pauseMs);
}

function emitProgress(state, io) {
  if (!io) return;

  const total = state.metrics.total || (state.pendingQueue.length + state.metrics.sent + state.metrics.failed);
  const processed = state.metrics.sent + state.metrics.failed;
  const progressPercent = total > 0
    ? Math.min(100, Math.round((processed / total) * 100))
    : 0;
  const estimatedRemainingMs = calculateEstimatedRemainingMs(state);

  const progress = {
    campaignId: state.id,
    name: state.name,
    status: state.status,
    sessionId: state.sessionId || 'main',
    total,
    sent: state.metrics.sent,
    failed: state.metrics.failed,
    pending: state.pendingQueue.length,
    processed,
    progress: progressPercent,
    progressPercent,
    avgDeliveryMs: state.metrics.avgDeliveryMs,
    startedAt: state.metrics.startedAt,
    inBreak: Boolean(state.inBreak),
    currentContact: state.currentContact || null,
    nextSendAt: state.nextSendAt || null,
    estimatedRemainingMs,
    estimatedFinishAt: new Date(Date.now() + estimatedRemainingMs).toISOString(),
  };

  io.emit('campaign:progress', progress);
  io.emit('campaigns.updated', progress);
}

async function persistProgress(state) {
  try {
    const sentContactIds = Array.isArray(state.sentQueue)
      ? state.sentQueue.map(c => campaignContactKey(c.contact || c))
      : [];
    const estimatedRemainingMs = calculateEstimatedRemainingMs(state);
    const total = state.metrics.total || (state.pendingQueue.length + state.metrics.sent + state.metrics.failed);
    const processed = state.metrics.sent + state.metrics.failed;
    const progressPercent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

    await campaignRepository.updateCampaign(state.id, {
      status: state.status,
      queue: {
        total,
        processed,
        sent: state.metrics.sent,
        failed: state.metrics.failed,
        paused: state.status === 'paused',
        pausedBySession: state.sessionPaused === true,
        sentContactIds,
        cancelledContactIds: state.cancelledContactIds || [],
        sessionResumedContactIds: state.sessionResumedContactIds || [],
        currentContact: state.currentContact || null,
        estimatedRemainingMs,
        estimatedFinishAt: new Date(Date.now() + estimatedRemainingMs).toISOString(),
        progressPercent,
      },
      startedAt: state.metrics.startedAt,
      completedAt: state.metrics.completedAt,
    }, state.companyId);
  } catch (err) {
    console.error(`[CampaignEngine] Persist failed for ${state.id}:`, err?.message || err);
  }
}

// ─── Dispatch Loop ───

async function runDispatchLoop(state, io) {
  if (state.status !== 'running' || state.processing) return;
  state.processing = true;

  try {
    while (state.pendingQueue.length > 0 && state.status === 'running') {
      const contact = state.pendingQueue.shift();
      state.currentIndex += 1;
      state.currentContact = {
        id: campaignContactKey(contact),
        name: contact?.name || contact?.contactName || 'Lead do Anúncio',
        phone: contact?.phone || contact?.number || '',
      };
      state.estimatedRemainingMs = calculateEstimatedRemainingMs(state);
      state.estimatedFinishAt = new Date(Date.now() + state.estimatedRemainingMs).toISOString();

      const result = await dispatchSingleMessage(state, contact, io);

      // Emit and persist progress after each message
      emitProgress(state, io);
      await persistProgress(state);

      if (state.pauseAfterApprovedContacts === true && state.pendingQueue.length > 0) {
        state.status = 'paused';
        state.sessionPaused = true;
        await persistProgress(state);
        emitProgress(state, io);
        break;
      }

      // Retry on backpressure
      if (result?.retry) {
        state.pendingQueue.unshift(contact);
        await interruptibleSleep(5000, state);
        continue;
      }

      // Human attendant break pause simulation (every 6 to 8 messages, 150-240s)
      if (state.metrics.sent > 0 && state.pendingQueue.length > 0 && state.metrics.sent >= state.nextPauseThreshold) {
        const pauseMin = state.settings.pauseMinMs || 150000;
        const pauseMax = state.settings.pauseMaxMs || 240000;
        const pauseDelay = Math.floor(Math.random() * (pauseMax - pauseMin + 1)) + pauseMin;
        console.log(`[CampaignEngine] Human break pause for ${state.id}: ${Math.round(pauseDelay / 1000)}s (simulating attendant break after ${state.metrics.sent} messages)`);
        state.inBreak = true;
        state.nextSendAt = Date.now() + pauseDelay;
        emitProgress(state, io);
        await interruptibleSleep(pauseDelay, state);
        state.inBreak = false;

        const nextGap = Math.floor(Math.random() * (state.settings.pauseEveryMax - state.settings.pauseEveryMin + 1)) + state.settings.pauseEveryMin;
        state.nextPauseThreshold = state.metrics.sent + nextGap;
      }

      // Random delay between messages (if more contacts remain and campaign is running)
      if (state.pendingQueue.length > 0 && state.status === 'running') {
        const delay = getRandomDelay(state);
        state.nextSendAt = Date.now() + delay;
        state.estimatedRemainingMs = calculateEstimatedRemainingMs(state);
        state.estimatedFinishAt = new Date(Date.now() + state.estimatedRemainingMs).toISOString();
        emitProgress(state, io);
        await interruptibleSleep(delay, state);
      }
    }

    // Campaign completed
    if (state.pendingQueue.length === 0 && state.status === 'running') {
      if (state.pauseAfterApprovedContacts === true) {
        state.status = 'paused';
        state.sessionPaused = true;
      } else {
        state.status = 'completed';
        state.metrics.completedAt = new Date().toISOString();
      }
      await persistProgress(state);
      emitProgress(state, io);
      console.log(`[CampaignEngine] Campaign ${state.id} ${state.status}: ${state.metrics.sent} sent, ${state.metrics.failed} failed`);
    }
  } catch (err) {
    console.error(`[CampaignEngine] Dispatch loop error for ${state.id}:`, err?.message || err);
    state.status = 'failed';
    await persistProgress(state);
    emitProgress(state, io);
  } finally {
    state.processing = false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

async function interruptibleSleep(ms, state) {
  const step = 500;
  let remaining = Math.max(0, ms);
  while (remaining > 0) {
    if (state && state.status !== 'running') {
      break;
    }
    const currentWait = Math.min(step, remaining);
    await sleep(currentWait);
    remaining -= currentWait;
  }
}

// ─── Public API ───

async function startCampaign(campaignId, companyId, io) {
  const campaign = await campaignRepository.getCampaignById(campaignId, companyId);
  if (!campaign) {
    throw new Error(`Campaign ${campaignId} not found`);
  }

  if (activeCampaigns.has(campaignId)) {
    throw new Error(`Campaign ${campaignId} already running`);
  }

  const state = createCampaignState({ ...campaign, companyId });
  const selectedSession = resolveCampaignSession(state.sessionId, companyId);
  if (!selectedSession) throw new Error('No connected WhatsApp session is available for this company.');
  state.sessionId = selectedSession.sessionId || selectedSession.id || selectedSession.name;
  state.status = 'running';
  state.metrics.startedAt = new Date().toISOString();

  activeCampaigns.set(campaignId, state);

  await campaignRepository.updateCampaign(campaignId, {
    status: 'running',
    startedAt: state.metrics.startedAt,
    settings: { ...campaign.settings, sessionId: state.sessionId },
  }, companyId);

  console.log(`[CampaignEngine] Starting campaign ${campaignId}: ${state.pendingQueue.length} contacts`);

  try {
    const { syncEngine } = require('./sync');
    syncEngine.dispatch('campaign.started', {
      campaignId,
      name: state.name,
      totalContacts: state.pendingQueue.length,
      tenantId: companyId || 'default',
    });
  } catch (_) {}

  // Start dispatch loop (non-blocking)
  runDispatchLoop(state, io).catch((err) => {
    console.error(`[CampaignEngine] Fatal error in campaign ${campaignId}:`, err?.message || err);
  });

  emitProgress(state, io);
  return getStatus(campaignId);
}

function pauseCampaign(campaignId, companyId) {
  const state = activeCampaigns.get(campaignId);
  if (!state || (companyId && state.companyId !== companyId)) return null;
  state.status = 'paused';
  state.sessionPaused = false;
  persistProgress(state).catch(() => {});
  return getStatus(campaignId);
}

async function pauseSessionCampaigns({ companyId, sessionId }) {
  if (!companyId || !sessionId) return 0;
  let paused = 0;
  for (const [campaignId, state] of activeCampaigns) {
    if (String(state.companyId) !== String(companyId) || String(state.sessionId || 'main') !== String(sessionId)
      || state.status !== 'running') continue;
    state.status = 'paused';
    state.sessionPaused = true;
    state.allowSessionResume = false;
    state.pauseAfterApprovedContacts = false;
    state.sessionResumedContactIds = [];
    paused++;
    await persistProgress(state);
  }
  const campaigns = await campaignRepository.listCampaigns(companyId);
  for (const campaign of campaigns) {
    if (campaign.status !== 'running' || String(campaign.settings?.sessionId || 'main') !== String(sessionId)) continue;
    await campaignRepository.updateCampaign(campaign.id, {
      status: 'paused',
      queue: { ...campaign.queue, paused: true, pausedBySession: true, sessionResumedContactIds: [] },
    }, companyId);
  }
  return paused;
}

function resumeCampaign(campaignId, io, companyId) {
  const state = activeCampaigns.get(campaignId);
  if (!state || (companyId && state.companyId !== companyId) || state.status !== 'paused') return null;
  if (!resolveCampaignSession(state.sessionId, state.companyId)) return null;
  state.status = 'running';
  state.sessionPaused = false;
  persistProgress(state).catch(() => {});
  runDispatchLoop(state, io).catch(() => {});
  return getStatus(campaignId);
}

async function resumeSessionCampaigns({ companyId, sessionId, io }) {
  if (!companyId || !sessionId) return 0;
  const campaigns = await campaignRepository.listCampaigns(companyId);
  let resumed = 0;
  for (const campaign of campaigns) {
    if (campaign.status !== 'paused' || campaign.queue?.pausedBySession !== true
      || String(campaign.settings?.sessionId || 'main') !== String(sessionId)
      || activeCampaigns.get(campaign.id)?.sessionPaused === true) continue;
    const current = activeCampaigns.get(campaign.id);
    if (current && current.sessionPaused !== true) {
      resumeCampaign(campaign.id, io, companyId);
      current.sessionPaused = false;
      await persistProgress(current);
    } else {
      activeCampaigns.delete(campaign.id);
      await campaignRepository.updateCampaign(campaign.id, {
        queue: { ...campaign.queue, paused: false, pausedBySession: false },
      }, companyId);
      await startCampaign(campaign.id, companyId, io);
    }
    resumed++;
  }
  return resumed;
}

function contactPhone(contact) {
  return normalizePhone(contact?.phone || contact?.number || contact?.remoteJid || '');
}

async function listSessionPausedCampaignContacts({ companyId, sessionId }) {
  if (!companyId || !sessionId) return [];
  const campaigns = await campaignRepository.listCampaigns(companyId);
  return campaigns.flatMap((campaign) => {
    if (campaign.queue?.pausedBySession !== true
      || String(campaign.settings?.sessionId || 'main') !== String(sessionId)) return [];
    const sent = new Set((campaign.queue?.sentContactIds || []).map(String));
    const cancelled = new Set((campaign.queue?.cancelledContactIds || []).map(String));
    return (campaign.selectedContacts || [])
      .filter((contact) => !sent.has(campaignContactKey(contact)) && !cancelled.has(campaignContactKey(contact)))
      .map((contact) => ({
        campaignId: campaign.id,
        campaignName: campaign.name,
        contact,
        state: campaign.status === 'running' ? 'em andamento' : 'pausada',
      }));
  });
}

async function resumeSessionContact({ companyId, sessionId, phone, io }) {
  if (!companyId || !sessionId || !phone) return 0;
  const targetPhone = normalizePhone(phone);
  const campaigns = await campaignRepository.listCampaigns(companyId);
  let resumed = 0;

  for (const campaign of campaigns) {
    if (campaign.queue?.pausedBySession !== true
      || String(campaign.settings?.sessionId || 'main') !== String(sessionId)) continue;
    const contact = (campaign.selectedContacts || []).find((candidate) => contactPhone(candidate) === targetPhone);
    if (!contact) continue;

    const contactId = campaignContactKey(contact);
    const sent = new Set((campaign.queue?.sentContactIds || []).map(String));
    const cancelled = new Set((campaign.queue?.cancelledContactIds || []).map(String));
    if (sent.has(contactId) || cancelled.has(contactId) || activeCampaigns.get(campaign.id)?.processing) continue;

    const approvedContactIds = Array.from(new Set([
      ...(campaign.queue?.sessionResumedContactIds || []).map(String),
      contactId,
    ]));
    const nextQueue = { ...campaign.queue, paused: true, pausedBySession: true, sessionResumedContactIds: approvedContactIds };
    const updated = await campaignRepository.updateCampaign(campaign.id, { queue: nextQueue }, companyId);
    const state = createCampaignState({ ...updated, queue: nextQueue, companyId });
    if (!state.pendingQueue.length) continue;
    const session = resolveCampaignSession(sessionId, companyId, true);
    if (!session) throw new Error('Conecte o WhatsApp antes de retomar este contato da campanha.');

    state.sessionId = session.sessionId || session.id || session.name || sessionId;
    state.allowSessionResume = true;
    state.pauseAfterApprovedContacts = true;
    state.sessionPaused = true;
    state.status = 'running';
    state.pendingQueue = [contact];
    state.metrics.startedAt = campaign.startedAt || new Date().toISOString();
    activeCampaigns.delete(campaign.id);
    activeCampaigns.set(campaign.id, state);
    runDispatchLoop(state, io).catch((error) => console.error(`[CampaignEngine] Reviewed contact dispatch failed for ${campaign.id}:`, error?.message || error));
    resumed++;
  }
  return resumed;
}

async function cancelSessionContact({ companyId, sessionId, phone }) {
  if (!companyId || !sessionId || !phone) return 0;
  const targetPhone = normalizePhone(phone);
  const campaigns = await campaignRepository.listCampaigns(companyId);
  let cancelled = 0;
  for (const campaign of campaigns) {
    if (campaign.queue?.pausedBySession !== true
      || String(campaign.settings?.sessionId || 'main') !== String(sessionId)) continue;
    const contact = (campaign.selectedContacts || []).find((candidate) => contactPhone(candidate) === targetPhone);
    if (!contact) continue;
    const contactId = campaignContactKey(contact);
    const sent = new Set((campaign.queue?.sentContactIds || []).map(String));
    const cancelledIds = new Set((campaign.queue?.cancelledContactIds || []).map(String));
    if (sent.has(contactId) || cancelledIds.has(contactId)) continue;
    cancelledIds.add(contactId);
    const nextQueue = { ...campaign.queue, cancelledContactIds: Array.from(cancelledIds), paused: true, pausedBySession: true };
    await campaignRepository.updateCampaign(campaign.id, { queue: nextQueue }, companyId);
    const current = activeCampaigns.get(campaign.id);
    if (current) {
      current.cancelledContactIds = Array.from(cancelledIds);
      current.pendingQueue = current.pendingQueue.filter((item) => campaignContactKey(item) !== contactId);
      await persistProgress(current);
    }
    cancelled++;
  }
  return cancelled;
}

async function resumeSessionAutomationSet({ companyId, sessionId, io }) {
  const queue = require('./outboundQueueService');
  const queueItems = await queue.resumeSessionItems({ companyId, sessionId });
  const campaigns = await campaignRepository.listCampaigns(companyId);
  let resumedCampaigns = 0;
  for (const campaign of campaigns) {
    if (campaign.queue?.pausedBySession !== true
      || String(campaign.settings?.sessionId || 'main') !== String(sessionId)
      || activeCampaigns.get(campaign.id)?.processing) continue;
    const sent = new Set((campaign.queue?.sentContactIds || []).map(String));
    const cancelled = new Set((campaign.queue?.cancelledContactIds || []).map(String));
    const approved = (campaign.selectedContacts || [])
      .filter((contact) => !sent.has(campaignContactKey(contact)) && !cancelled.has(campaignContactKey(contact)))
      .map(campaignContactKey);
    if (!approved.length) continue;
    const nextQueue = { ...campaign.queue, paused: true, pausedBySession: true, sessionResumedContactIds: approved };
    const updated = await campaignRepository.updateCampaign(campaign.id, { queue: nextQueue }, companyId);
    const state = createCampaignState({ ...updated, queue: nextQueue, companyId });
    const session = resolveCampaignSession(sessionId, companyId, true);
    if (!session) throw new Error('Conecte o WhatsApp antes de retomar as campanhas revisadas.');
    state.pendingQueue = (campaign.selectedContacts || []).filter((contact) => approved.includes(campaignContactKey(contact)));
    state.sessionId = session.sessionId || session.id || session.name || sessionId;
    state.allowSessionResume = true;
    state.pauseAfterApprovedContacts = false;
    state.sessionPaused = false;
    state.status = 'running';
    state.metrics.startedAt = campaign.startedAt || new Date().toISOString();
    activeCampaigns.set(campaign.id, state);
    runDispatchLoop(state, io).catch((error) => console.error(`[CampaignEngine] Reviewed campaign dispatch failed for ${campaign.id}:`, error?.message || error));
    resumedCampaigns++;
  }
  return { queueItems, campaigns: resumedCampaigns };
}

function cancelCampaign(campaignId, companyId) {
  const state = activeCampaigns.get(campaignId);
  if (!state || (companyId && state.companyId !== companyId)) return null;
  state.status = 'cancelled';
  state.metrics.completedAt = new Date().toISOString();
  persistProgress(state).catch(() => {});
  activeCampaigns.delete(campaignId);
  return { id: campaignId, status: 'cancelled' };
}

function getStatus(campaignId, companyId) {
  const state = activeCampaigns.get(campaignId);
  if (!state || (companyId && state.companyId !== companyId)) return null;

  const estimatedRemainingMs = calculateEstimatedRemainingMs(state);
  const total = state.metrics.total || (state.pendingQueue.length + state.metrics.sent + state.metrics.failed);
  const processed = state.metrics.sent + state.metrics.failed;
  const progressPercent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

  return {
    id: state.id,
    name: state.name,
    status: state.status,
    sessionId: state.sessionId || 'main',
    metrics: {
      ...state.metrics,
      total,
      processed,
      progressPercent,
      estimatedRemainingMs,
      estimatedFinishAt: new Date(Date.now() + estimatedRemainingMs).toISOString(),
    },
    pending: state.pendingQueue.length,
    currentContact: state.currentContact || null,
    nextSendAt: state.nextSendAt || null,
    inBreak: Boolean(state.inBreak),
    estimatedRemainingMs,
    estimatedFinishAt: new Date(Date.now() + estimatedRemainingMs).toISOString(),
    progressPercent,
    settings: { ...state.settings },
  };
}

function listActive(companyId) {
  const results = [];
  for (const [id, state] of activeCampaigns) {
    if (!companyId || state.companyId === companyId) results.push(getStatus(id));
  }
  return results;
}

function stopAll() {
  for (const [id, state] of activeCampaigns) {
    if (state.status === 'running') {
      state.status = 'paused';
    }
    persistProgress(state).catch(() => {});
  }
  activeCampaigns.clear();
}

function isRunning(campaignId) {
  if (campaignId) {
    const state = activeCampaigns.get(campaignId);
    return Boolean(state && state.status === 'running');
  }
  return Array.from(activeCampaigns.values()).some((s) => s.status === 'running');
}

module.exports = {
  cancelCampaign,
  createCampaignState,
  getCampaignTypingDelay,
  getRandomDelay,
  getStatus,
  isRunning,
  listActive,
  pauseCampaign,
  pauseSessionCampaigns,
  resumeCampaign,
  resumeSessionAutomationSet,
  resumeSessionCampaigns,
  listSessionPausedCampaignContacts,
  resumeSessionContact,
  cancelSessionContact,
  startCampaign,
  stopAll,
};
