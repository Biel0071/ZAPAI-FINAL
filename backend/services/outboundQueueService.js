const fs = require('fs/promises');
const path = require('path');

const messageStore = require('../src/data/store/messageStore');
const sessionManager = require('./sessionManager');
const whatsappService = require('./whatsappService');
const { registerOutgoingMessage } = require('../src/api/controllers/messages');
const { getAutomatedReplyPermission } = require('./aiReplyGuard');
const { emitAIResponseProgress } = require('./aiResponseProgressService');
const correlationTracker = require('./correlationTracker');
const messageAckPipeline = require('./messageAckPipeline');
const { query: dbQuery } = require('../src/infrastructure/config/database');
const { emitToTenantWithAliases } = require('./realtime/tenantRooms');

const QUEUE_FILE_PATH = path.join(__dirname, '..', '..', 'data', 'json_db', 'outbound_queue.json');

const STATES = {
  CANCELLED: 'cancelled',
  DEAD_LETTER: 'dead_letter',
  FAILED: 'failed',
  PROCESSING: 'processing',
  QUEUED: 'queued',
  SENT: 'sent',
};

const DEFAULT_CONFIG = {
  allowTestHooks: String(process.env.OUTBOUND_QUEUE_ALLOW_TEST_HOOKS || '').toLowerCase() === 'true',
  baseDelayMs: Number(process.env.OUTBOUND_QUEUE_BASE_DELAY_MS) || 1000,
  jitterMs: Number(process.env.OUTBOUND_QUEUE_JITTER_MS) || 250,
  maxAttempts: Number(process.env.OUTBOUND_QUEUE_MAX_ATTEMPTS) || 3,
  maxDelayMs: Number(process.env.OUTBOUND_QUEUE_MAX_DELAY_MS) || 60000,
  pollMs: Number(process.env.OUTBOUND_QUEUE_POLL_MS) || 1000,
};

let storeRef = null;
let workerTimer = null;
let workerWakeupTimer = null;
let activeWorkers = 0;
const MAX_CONCURRENT_DISPATCHES = Math.max(1, Number(process.env.OUTBOUND_QUEUE_CONCURRENCY) || 3);
let persistLock = Promise.resolve();
let enqueueLock = Promise.resolve();
const uncommittedItems = new Set();
let queueState = {
  items: [],
  version: 1,
};

function scheduleNextWorkerTick() {
  const now = Date.now();
  let earliestDue = Infinity;
  for (const item of queueState.items) {
    if (item.state !== STATES.QUEUED && item.state !== STATES.FAILED) continue;
    if (uncommittedItems.has(item.id) || (item.isPaused && item.sessionResumeApproved !== true)) continue;
    const dueAt = new Date(item.nextAttemptAt || item.createdAt).getTime();
    if (Number.isFinite(dueAt) && dueAt < earliestDue) {
      earliestDue = dueAt;
    }
  }
  if (earliestDue < Infinity) {
    const delay = Math.max(50, Math.min(earliestDue - now, DEFAULT_CONFIG.pollMs));
    if (workerWakeupTimer) clearTimeout(workerWakeupTimer);
    workerWakeupTimer = setTimeout(() => {
      processOneItem().catch(err => console.error('[OUTBOUND_QUEUE] Wakeup tick failed:', err?.message || err));
    }, delay);
    if (workerWakeupTimer && typeof workerWakeupTimer.unref === 'function') {
      workerWakeupTimer.unref();
    }
  }
}

function nowIso() {
  return new Date().toISOString();
}

function sanitizeError(error) {
  const message = error?.message || String(error || 'Unknown error');
  const code = error?.code || 'OUTBOUND_SEND_FAILED';
  return { code, message, timestamp: nowIso() };
}

function normalizePhone(phone) {
  return whatsappService.normalizePhone(String(phone || ''));
}

function isExemptFromAutomationPause(item) {
  if (!item) return false;
  // Human operator manual messages and quick replies triggered from inbox must NEVER be blocked by session automation pause
  if (item.metadata?.isManual === true) return true;
  if (item.metadata?.source === 'human') return true;
  if (item.metadata?.source === 'quick_reply') return true;
  if (item.metadata?.isQuickReply === true) return true;
  return false;
}

function nextBackoffMs(attempt) {
  const exp = Math.max(0, Number(attempt) - 1);
  const base = Math.min(DEFAULT_CONFIG.baseDelayMs * 2 ** exp, DEFAULT_CONFIG.maxDelayMs);
  const jitter = Math.floor(Math.random() * Math.max(0, DEFAULT_CONFIG.jitterMs));
  return base + jitter;
}

function canUseTestHooks() {
  return DEFAULT_CONFIG.allowTestHooks || String(process.env.NODE_ENV || 'development').toLowerCase() !== 'production';
}

function cloneItem(item) {
  return JSON.parse(JSON.stringify(item));
}

async function ensureQueueFile() {
  await fs.mkdir(path.dirname(QUEUE_FILE_PATH), { recursive: true });

  try {
    await fs.access(QUEUE_FILE_PATH);
  } catch {
    await fs.writeFile(QUEUE_FILE_PATH, JSON.stringify(queueState, null, 2) + '\n', 'utf8');
  }
}

async function loadQueueState() {
  await ensureQueueFile();
  const raw = await fs.readFile(QUEUE_FILE_PATH, 'utf8');

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.items)) {
      throw new Error('Invalid queue state file format.');
    }

    queueState = {
      items: parsed.items,
      version: Number(parsed.version) || 1,
    };
  } catch (error) {
    // Bugfix#4: preserve corrupted file for forensics instead of silently
    // discarding queued work.
    const backupPath = `${QUEUE_FILE_PATH}.corrupt-${Date.now()}.bak`;
    try {
      await fs.rename(QUEUE_FILE_PATH, backupPath);
      console.error(
        `[OUTBOUND_QUEUE] Corrupt queue file backed up to ${backupPath}: ${error?.message || error}`
      );
    } catch (renameError) {
      console.error(
        '[OUTBOUND_QUEUE] Failed to back up corrupt queue file:',
        renameError?.message || renameError
      );
    }

    queueState = {
      items: [],
      version: 1,
    };
    await saveQueueState();
  }
}

let pendingSave = null;

// Terminal items are only kept long enough for idempotency / audit; dead letters are kept longer
// (and capped) because operators reprocess them.
const TERMINAL_RETENTION_MS = Number(process.env.OUTBOUND_QUEUE_TERMINAL_RETENTION_MS) || 15 * 60 * 1000;
const DEAD_LETTER_RETENTION_MS = Number(process.env.OUTBOUND_QUEUE_DEAD_LETTER_RETENTION_MS) || 7 * 24 * 3600 * 1000;
const DEAD_LETTER_MAX = Number(process.env.OUTBOUND_QUEUE_DEAD_LETTER_MAX) || 500;

function pruneTerminalItems(now = Date.now()) {
  const before = queueState.items.length;
  let deadLetters = 0;
  const kept = [];
  // Newest first so the DEAD_LETTER_MAX cap keeps the most recent ones.
  const items = queueState.items;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (uncommittedItems.has(item.id)) { kept.push(item); continue; }
    const age = now - (new Date(item.updatedAt || item.createdAt).getTime() || 0);
    if (item.state === STATES.SENT || item.state === STATES.CANCELLED) {
      if (age <= TERMINAL_RETENTION_MS) kept.push(item);
    } else if (item.state === STATES.DEAD_LETTER) {
      if (age <= DEAD_LETTER_RETENTION_MS && ++deadLetters <= DEAD_LETTER_MAX) kept.push(item);
    } else {
      kept.push(item);
    }
  }
  if (kept.length !== before) queueState.items = kept.reverse();
  return before - kept.length;
}

async function writeQueueFileAtomic() {
  pruneTerminalItems();
  // Serialize at write time so coalesced callers persist the latest state.
  const next = JSON.stringify(queueState) + '\n';
  // Atomic write (unique tmp + rename with Windows retry) so crashes and collisions never corrupt the queue.
  const tmpPath = `${QUEUE_FILE_PATH}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmpPath, next, 'utf8');
    try {
      await fs.rename(tmpPath, QUEUE_FILE_PATH);
    } catch (renameErr) {
      if (['EPERM', 'EBUSY', 'EACCES'].includes(renameErr?.code)) {
        await new Promise(r => setTimeout(r, 25));
        await fs.rename(tmpPath, QUEUE_FILE_PATH);
      } else {
        throw renameErr;
      }
    }
  } catch (err) {
    if (typeof fs.unlink === 'function') {
      await fs.unlink(tmpPath).catch(() => {});
    }
    throw err;
  }
}

// While a write is in flight, all new callers share ONE trailing write that
// starts after it, so N saves cost at most 2 serializations instead of N.
async function saveQueueState() {
  if (!pendingSave) {
    const run = persistLock.catch(() => {}).then(() => {
      pendingSave = null;
      return writeQueueFileAtomic();
    });
    pendingSave = run;
    persistLock = run;
  }
  await pendingSave;
}

async function getSessionSocket(sessionId, companyId, allowSessionPause = false) {
  const normalizedSessionId = sessionManager.normalizeSessionName(sessionId || sessionManager.DEFAULT_SESSION);
  const session = sessionManager.getSession(normalizedSessionId);
  const owner = await dbQuery('SELECT session_id FROM sessions WHERE company_id = $1 AND session_id = $2 LIMIT 1', [companyId, normalizedSessionId]);
  if (!owner.rows.length || (session?.companyId && String(session.companyId) !== String(companyId))) {
    throw Object.assign(new Error('WhatsApp session does not belong to this company.'), { code: 'SESSION_FORBIDDEN', nonRetryable: true });
  }
  if (session?.sock && session.status === 'connected' && session.systemConnected !== false
    && (session.automationPaused !== true || allowSessionPause)) {
    return {
      session,
      sock: session.sock,
    };
  }

  throw Object.assign(new Error('No active WhatsApp session is available.'), {
    code: 'SESSION_UNAVAILABLE',
  });
}

function buildQueuedItem(payload = {}) {
  const phone = normalizePhone(payload.phone || payload.chatId);
  const text = String(payload.text || payload.message || '').trim();
  const isMedia = payload.mediaType && payload.mediaPath;

  if (!phone || (!text && !isMedia)) {
    throw Object.assign(new Error('The fields phone/chatId and text/message/media are required.'), {
      code: 'INVALID_QUEUE_PAYLOAD',
    });
  }

  if (!String(payload.companyId || '').trim() || !String(payload.sessionId || '').trim()) throw Object.assign(new Error('Company and connection are required.'), { code: 'INVALID_QUEUE_CONTEXT', status: 400 });
  const timestamp = nowIso();

  return {
    attemptCount: 0,
    correlationId: String(payload.correlationId || correlationTracker.generateMessageTraceId()),
    companyId: String(payload.companyId).trim(),
    createdAt: timestamp,
    deadLetterAt: null,
    failureHistory: [],
    id: `oq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    lastFailure: null,
    maxAttempts: Math.max(1, Number(payload.maxAttempts) || DEFAULT_CONFIG.maxAttempts),
    nextAttemptAt: payload.nextAttemptAt || timestamp,
    phone,
    processingStartedAt: null,
    sentAt: null,
    sessionId: sessionManager.normalizeSessionName(payload.sessionId || sessionManager.DEFAULT_SESSION),
    state: STATES.QUEUED,
    text,
    mediaType: payload.mediaType || null,
    mediaPath: payload.mediaPath || null,
    fileName: payload.fileName || null,
    actions: payload.actions || null,
    updatedAt: timestamp,
    metadata: payload.metadata || {},
    testing: payload.testing || {},
  };
}

async function persistSuccessfulSend(item) {
  const normalizedPhone = normalizePhone(item.phone);

  if (item.metadata?.persistedMessageId && storeRef?.databaseEnabled) {
    const persisted = await dbQuery(
      'UPDATE messages SET whatsapp_message_id = $1, status = $2 WHERE id = $3 AND company_id = $4 RETURNING *',
      [item.whatsappMessageId || null, item.status || 'sent', item.metadata.persistedMessageId, item.companyId]
    );
    if (!persisted.rows?.length) throw Object.assign(new Error('Persisted message not found in this company.'), { code: 'MESSAGE_FORBIDDEN', nonRetryable: true });
    try {
      await require('./webhookService').dispatchEvent({ tenantId: item.companyId, event: 'message_sent', payload: { conversationId: item.metadata.conversationId, messageId: item.metadata.persistedMessageId, phone: item.phone, text: item.text } });
      require('./sync').syncEngine.dispatch('message.sent', { tenantId: item.companyId, conversationId: item.metadata.conversationId, messageId: item.metadata.persistedMessageId, phone: item.phone, text: item.text });
    } catch (error) { console.error('[OUTBOUND_QUEUE] Delivery notification failed:', error.message); }
    return { message: persisted.rows?.[0] || { id: item.metadata.persistedMessageId }, mode: 'database' };
  }

  if (!storeRef?.databaseEnabled) {
    const memEntry = messageStore.addMessage(normalizedPhone, {
      content: item.text,
      createdAt: nowIso(),
      fromMe: true,
      mediaPath: item.mediaPath || null,
      mediaType: item.mediaType || null,
      sessionId: item.sessionId,
      conversationId: `chat-${normalizedPhone}`,
      status: 'sent',
    });

    return {
      message: memEntry,
      mode: 'memory',
    };
  }

  const session = sessionManager.getSession(item.sessionId) || {};
  const persisted = await registerOutgoingMessage(storeRef, {
    companyId: item.companyId,
    conversationId: item.metadata?.conversationId || null,
    contactId: item.metadata?.contactId || null,
    name: session?.phone || 'Unknown',
    phone: normalizedPhone,
    sessionId: item.sessionId,
    source: item.metadata?.ai_response ? 'ai' : (item.metadata?.source || 'human'),
    text: item.text,
    mediaPath: item.mediaPath || null,
    mediaType: item.mediaType || null,
    status: item.status || 'pending',
    whatsappMessageId: item.whatsappMessageId || null,
    remoteJid: item.remoteJid || null,
  });

  return {
    message: persisted?.message || null,
    mode: 'database',
  };
}

const activeWaitWakers = new Map();

function waitInterruptible(ms, item) {
  const duration = Math.max(0, Number(ms) || 0);
  if (!duration || item?.cancelRequested) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (item?.id && activeWaitWakers.get(item.id) === finish) {
        activeWaitWakers.delete(item.id);
      }
      if (item && item._wakeWait === finish) item._wakeWait = null;
      resolve();
    };
    const timer = setTimeout(finish, duration);
    if (item?.id) activeWaitWakers.set(item.id, finish);
    if (item) item._wakeWait = finish;
  });
}

async function executeOutbound(item) {
  if (item.cancelRequested) return { cancelled: true, reason: 'user_cancelled' };
  if (!String(item.text || '').trim() && !item.mediaPath && !item.mediaType) {
    console.warn(`[OUTBOUND_QUEUE] Cancelled empty message dispatch with no media for ${item.phone}`);
    return { cancelled: true, reason: 'empty_content' };
  }
  const forceResult = String(item.testing?.forceResult || '').toLowerCase();

  if (canUseTestHooks() && forceResult === 'failed') {
    throw Object.assign(new Error('Forced failure for queue validation.'), {
      code: 'FORCED_FAILURE',
    });
  }

  if (canUseTestHooks() && forceResult === 'sent') {
    return persistSuccessfulSend(item);
  }

  if (!sessionManager.isRuntimeActive()) {
    throw Object.assign(new Error('System is inactive. Activate it with POST /system/start.'), {
      code: 'SYSTEM_INACTIVE',
    });
  }

  const approvedSessionPause = item.sessionResumeApproved === true || isExemptFromAutomationPause(item);
  const { session, sock } = await getSessionSocket(item.sessionId, item.companyId, approvedSessionPause);

  // Handle delay/typing simulator for any item in outbound queue (AI, flows, quick replies, campaigns)
  const isFlow = Boolean(item.metadata?.isFlowStep);
  const responseDelayMs = isFlow ? 0 : Math.max(0, Number(item.metadata?.responseDelayMs ?? item.metadata?.delayMs ?? 0));
  const isTestContext = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID) || process.argv.some(a => a.includes('test'));

  let typingDelayMs = Math.max(0, Number(item.metadata?.typingDelayMs ?? item.metadata?.typingMs ?? 0));
  if (typingDelayMs === 0 && !isTestContext && !process.env.DISABLE_QUEUE_DELAYS) {
    if (item.metadata?.isFlowStep || item.metadata?.isQuickReply || item.metadata?.source === 'quick_reply') {
      if (item.mediaType === 'audio') {
        typingDelayMs = 3000 + Math.floor(Math.random() * 1500);
      } else if (item.text) {
        const textLen = String(item.text).length;
        typingDelayMs = Math.min(5500, Math.max(2000, 1500 + Math.floor(textLen * 30))) + Math.floor(Math.random() * 800);
      } else {
        typingDelayMs = 2000 + Math.floor(Math.random() * 1000);
      }
    }
  }

  const io = storeRef?.io || global.io;
  const publishProgress = (status, details = {}) => {
    if (item.metadata?.ai_response !== true) return null;
    return emitAIResponseProgress(io, {
      companyId: item.companyId,
      conversationId: item.metadata?.conversationId,
      phone: item.phone,
      sessionId: item.sessionId,
      agentName: item.metadata?.agentName,
      startedAt: item.metadata?.progressStartedAt || item.createdAt,
      status,
      ...details,
    });
  };

  const initialPermission = await getAutomatedReplyPermission(item);
  if (!initialPermission.allowed) {
    if (['session_disconnected', 'session_automation_paused'].includes(initialPermission.reason)) {
      throw Object.assign(new Error('WhatsApp session disconnected before message transport.'), {
        code: 'SESSION_UNAVAILABLE',
        nonRetryable: true,
      });
    }
    publishProgress('cancelled', { message: 'Resposta cancelada porque a IA foi desativada.' });
    console.log(`[OUTBOUND_QUEUE] AI response cancelled before delay for ${item.phone}: ${initialPermission.reason}`);
    return { cancelled: true, reason: initialPermission.reason };
  }

  publishProgress('waiting', {
    estimatedMs: responseDelayMs + typingDelayMs,
    message: 'Resposta pronta; aguardando o momento configurado para responder.',
  });

  const honorDelay = !isTestContext || Boolean(item.testing?.honorDelayInTests);
  if (responseDelayMs > 0 && honorDelay) {
    await waitInterruptible(responseDelayMs, item);
  }
  if (item.cancelRequested) {
    publishProgress('cancelled', { message: 'Mensagem agrupada com novo envio do cliente.' });
    return { cancelled: true, reason: item.cancelReason || 'superseded_by_customer_burst' };
  }

  if (typingDelayMs > 0 && honorDelay) {
    publishProgress('typing', {
      estimatedMs: typingDelayMs,
      message: `${item.metadata?.agentName || 'Atendente'} está ${item.mediaType === 'audio' ? 'gravando áudio' : 'digitando'}...`,
    });
    const jid = String(item.phone).includes('@') ? item.phone : `${item.phone}@s.whatsapp.net`;
    const presenceType = item.mediaType === 'audio' ? 'recording' : 'composing';
    await sock.presenceSubscribe?.(jid).catch(() => {});
    await sock.sendPresenceUpdate?.(presenceType, jid).catch(() => {});
    await waitInterruptible(typingDelayMs, item);
    await sock.sendPresenceUpdate?.('paused', jid).catch(() => {});
  }

  const aiPermission = await getAutomatedReplyPermission(item);
  if (item.cancelRequested) {
    publishProgress('cancelled', { message: 'Mensagem agrupada com novo envio do cliente.' });
    return { cancelled: true, reason: item.cancelReason || 'superseded_by_customer_burst' };
  }
  if (!aiPermission.allowed) {
    if (['session_disconnected', 'session_automation_paused'].includes(aiPermission.reason)) {
      throw Object.assign(new Error('WhatsApp session disconnected before message transport.'), {
        code: 'SESSION_UNAVAILABLE',
        nonRetryable: true,
      });
    }
    publishProgress('cancelled', { message: 'Resposta cancelada porque a IA foi desativada antes do envio.' });
    console.log(`[OUTBOUND_QUEUE] AI response cancelled before send for ${item.phone}: ${aiPermission.reason}`);
    return { cancelled: true, reason: aiPermission.reason };
  }

  const currentSession = sessionManager.getSession(item.sessionId);
  if (!currentSession?.sock || currentSession.sock !== sock
    || String(currentSession.status || '').toLowerCase() !== 'connected'
    || currentSession.systemConnected === false || (currentSession.automationPaused === true && !approvedSessionPause)) {
    throw Object.assign(new Error('WhatsApp session disconnected before message transport.'), {
      code: 'SESSION_UNAVAILABLE',
      nonRetryable: true,
    });
  }

  publishProgress('sending', { message: 'Enviando resposta para o WhatsApp.' });

  let whatsappMessageId = item.whatsappMessageId ? String(item.whatsappMessageId) : null;
  let remoteJid = item.remoteJid || null;

  if (whatsappMessageId) {
    console.log(`[OUTBOUND_QUEUE] transport_send SKIPPED - already dispatched to WhatsApp whatsappMessageId=${whatsappMessageId} correlationId=${item.correlationId || 'n/a'} queueId=${item.id}`);
  } else {
    let sendResult;
    const beforeSend = async () => {
      const latestSession = sessionManager.getSession(item.sessionId);
      if (!latestSession?.sock || latestSession.sock !== sock
        || String(latestSession.status || '').toLowerCase() !== 'connected'
        || latestSession.systemConnected === false || (latestSession.automationPaused === true && !approvedSessionPause)) {
        throw Object.assign(new Error('WhatsApp session disconnected before message transport.'), {
          code: 'SESSION_UNAVAILABLE',
          nonRetryable: true,
        });
      }
      const permission = item.cancelRequested ? { allowed: false, reason: 'user_cancelled' } : await getAutomatedReplyPermission(item);
      if (!permission.allowed) publishProgress('cancelled', { message: 'Resposta cancelada pelo controle da automação antes do transporte.' });
      return permission;
    };
    if (item.mediaType && item.mediaPath) {
      console.log(`[OUTBOUND_QUEUE] transport_send correlationId=${item.correlationId || 'n/a'} queueId=${item.id} kind=media phone=${item.phone}`);
      sendResult = await whatsappService.sendMediaMessage(sock, item.phone, item.mediaType, item.mediaPath, {
        caption: item.text,
        fileName: item.fileName,
        mimetype: item.metadata?.mimetype,
        ptt: item.metadata?.ptt !== undefined ? Boolean(item.metadata.ptt) : item.mediaType === 'audio',
        beforeSend,
        title: item.metadata?.title,
        price: item.metadata?.price,
        productId: item.metadata?.productId,
        description: item.metadata?.description,
      });
    } else {
      console.log(`[OUTBOUND_QUEUE] transport_send correlationId=${item.correlationId || 'n/a'} queueId=${item.id} kind=text phone=${item.phone}`);
      sendResult = await whatsappService.sendMessage(sock, item.phone, item.text, { beforeSend });
    }

    if (!sendResult?.key?.id) {
      throw Object.assign(new Error('Message send failed: Baileys did not return a message id.'), {
        code: 'SEND_FAILED',
      });
    }

    whatsappMessageId = String(sendResult.key.id);
    remoteJid = sendResult.key.remoteJid || null;
    item.whatsappMessageId = whatsappMessageId;
    item.remoteJid = remoteJid;
    item.transportDelivered = true;
  }

  const res = await persistSuccessfulSend({
    ...item,
    sessionId: session?.sessionId || item.sessionId,
    status: messageAckPipeline.ACK_STATES.PENDING,
    whatsappMessageId,
    remoteJid,
  });

  if (item.metadata?.ai_response && item.metadata?.burstKey) {
    try {
      require('./inboundBurstCoordinator').markBurstDispatched(item.metadata.burstKey, item.metadata.burstEpoch);
    } catch (_) {}
  }

  const statusIo = storeRef?.io || global.io;
  if (statusIo && item.metadata?.persistedMessageId) {
    emitToTenantWithAliases(statusIo, item.companyId, 'message_status', {
      messageId: item.metadata.persistedMessageId,
      status: 'sent',
      chatId: item.phone,
      whatsappMessageId,
    }, ['message:status']);
  }

  messageAckPipeline.transitionAck(whatsappMessageId, messageAckPipeline.ACK_STATES.PENDING, {
    chatId: item.phone,
    sessionId: session?.sessionId || item.sessionId,
    companyId: item.companyId,
    correlationId: item.correlationId,
  });

  if (res?.message?.id) {
    messageAckPipeline.registerDbMapping(whatsappMessageId, res.message.id);
  }

  correlationTracker.traceLog(item.correlationId, 'ack.waiting', 'Worker is waiting for WhatsApp server ACK.', {
    companyId: item.companyId,
    messageId: whatsappMessageId,
    queueId: item.id,
  });
  // Baileys returning a WhatsApp message id means the transport accepted the
  // send. Do not hold the queue item waiting for a later ACK: an ACK timeout
  // is ambiguous and re-running this item can deliver the same message twice.
  // Subsequent ACK events update the persisted record asynchronously.
  const ackEntry = messageAckPipeline.getAckState(whatsappMessageId) || {
    status: messageAckPipeline.ACK_STATES.PENDING,
    messageId: whatsappMessageId,
  };
  if (res?.message?.id) {
    const io = storeRef?.io || global.io;
    if (io) messageAckPipeline.emitAckUpdate(io, ackEntry);
  }
  correlationTracker.traceLog(item.correlationId, 'database.persisted', 'Confirmed outbound message persisted.', {
    companyId: item.companyId,
    dbMessageId: res?.message?.id,
    messageId: whatsappMessageId,
    queueId: item.id,
    status: ackEntry.status,
  });

  return res;
}

function pickNextProcessableItem() {
  const now = Date.now();
  const sessionCache = new Map();

  // Protect per-contact concurrency: don't dispatch another message to the same recipient while one is in-flight
  const activeProcessingPhones = new Set();
  const activeProcessingFlows = new Set();
  for (const item of queueState.items) {
    if (item.state === STATES.PROCESSING) {
      if (item.phone) activeProcessingPhones.add(normalizePhone(item.phone));
      if (item.metadata?.flowRunId) activeProcessingFlows.add(item.metadata.flowRunId);
    }
  }

  let best = null;
  let bestAt = Infinity;
  for (const item of queueState.items) {
    // Cheap state check first: terminal items never need a session lookup.
    if (item.state !== STATES.QUEUED && item.state !== STATES.FAILED) continue;
    if (uncommittedItems.has(item.id) || (item.isPaused && item.sessionResumeApproved !== true)) continue;
    const isManual = isExemptFromAutomationPause(item);
    if (item.sessionPaused && item.sessionResumeApproved !== true && !isManual) continue;

    // Contact concurrency lock: don't start sending another item for this contact while one is processing
    const normalizedTarget = item.phone ? normalizePhone(item.phone) : null;
    if (normalizedTarget && activeProcessingPhones.has(normalizedTarget)) continue;

    // Strict sequential flow ordering: all preceding steps of the same flow run MUST be completed (SENT or CANCELLED)
    if (item.metadata?.isFlowStep && item.metadata?.flowRunId) {
      if (activeProcessingFlows.has(item.metadata.flowRunId)) continue;
      const currentStepNum = Number(item.metadata.currentStep || 1);
      if (currentStepNum > 1) {
        const hasUnfinishedPriorStep = queueState.items.some((other) =>
          other !== item &&
          other.companyId === item.companyId &&
          other.metadata?.flowRunId === item.metadata.flowRunId &&
          Number(other.metadata?.currentStep || 0) < currentStepNum &&
          [STATES.QUEUED, STATES.PROCESSING, STATES.FAILED].includes(other.state) &&
          !other.cancelRequested
        );
        if (hasUnfinishedPriorStep) continue;
      }
    }

    const dueAt = new Date(item.state === STATES.QUEUED ? (item.nextAttemptAt || item.createdAt) : (item.nextAttemptAt || 0)).getTime();
    if (!(dueAt <= now) || dueAt >= bestAt) continue;
    let session = sessionCache.get(item.sessionId);
    if (session === undefined) {
      session = sessionManager.getSession(item.sessionId) || null;
      sessionCache.set(item.sessionId, session);
    }
    if (!session?.sock || String(session.status || '').toLowerCase() !== 'connected'
      || session.systemConnected === false) continue;
    if (session.automationPaused === true && item.sessionResumeApproved !== true && !isManual) continue;
    best = item;
    bestAt = dueAt;
  }
  return best;
}

async function pauseSessionItems({ companyId, sessionId }) {
  if (!companyId || !sessionId) return 0;
  let paused = 0;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || item.sessionId !== sessionId) continue;
    if (isExemptFromAutomationPause(item)) continue;
    if ([STATES.QUEUED, STATES.FAILED, STATES.PROCESSING].includes(item.state) && !item.sessionPaused) {
      item.sessionPaused = true;
      item.sessionResumeApproved = false;
      item.updatedAt = nowIso();
      paused++;
    }
  }
  if (paused) await saveQueueState();
  return paused;
}

async function resumeSessionItems({ companyId, sessionId }) {
  if (!companyId || !sessionId) return 0;
  let resumed = 0;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || item.sessionId !== sessionId
      || !item.sessionPaused) continue;
    // Approve each item individually while leaving the session itself paused.
    item.sessionPaused = true;
    item.sessionResumeApproved = true;
    if (!item.isPaused) item.state = STATES.QUEUED;
    item.nextAttemptAt = nowIso();
    item.updatedAt = nowIso();
    resumed++;
  }
  if (resumed) await saveQueueState();
  return resumed;
}

function listSessionPausedItems({ companyId, sessionId }) {
  if (!companyId || !sessionId) return [];
  return queueState.items
    .filter((item) => String(item.companyId) === String(companyId)
      && String(item.sessionId) === String(sessionId)
      && item.sessionPaused === true
      && [STATES.QUEUED, STATES.FAILED, STATES.PROCESSING].includes(item.state))
    .map(cloneItem);
}

async function resumeContactItems({ companyId, sessionId, phone }) {
  if (!companyId || !sessionId || !phone) return 0;
  const targetPhone = normalizePhone(phone);
  let resumed = 0;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || String(item.sessionId) !== String(sessionId)
      || normalizePhone(item.phone) !== targetPhone || item.sessionPaused !== true
      || ![STATES.QUEUED, STATES.FAILED, STATES.PROCESSING].includes(item.state)) continue;
    item.sessionPaused = false;
    item.sessionResumeApproved = true;
    item.cancelRequested = false;
    if (item.state !== STATES.PROCESSING) item.state = STATES.QUEUED;
    item.nextAttemptAt = nowIso();
    item.updatedAt = nowIso();
    resumed++;
  }
  if (resumed) {
    await saveQueueState();
    queueMicrotask(() => processOneItem().catch((error) => console.error('[OUTBOUND_QUEUE] Reviewed resume cycle failed:', error.message)));
  }
  return resumed;
}

async function cancelContactItems({ companyId, sessionId, phone }) {
  if (!companyId || !sessionId || !phone) return 0;
  const targetPhone = normalizePhone(phone);
  let cancelled = 0;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || String(item.sessionId) !== String(sessionId)
      || normalizePhone(item.phone) !== targetPhone || item.sessionPaused !== true
      || ![STATES.QUEUED, STATES.FAILED, STATES.PROCESSING].includes(item.state)) continue;
    item.sessionResumeApproved = false;
    item.cancelRequested = true;
    if (item.state !== STATES.PROCESSING) {
      item.state = STATES.CANCELLED;
      item.cancelledAt = nowIso();
      item.nextAttemptAt = null;
    }
    item.updatedAt = nowIso();
    cancelled++;
  }
  if (cancelled) await saveQueueState();
  return cancelled;
}

async function cancelPendingAiItems({
  companyId,
  sessionId,
  phone,
  conversationId,
  reason = 'superseded_by_customer_burst',
} = {}) {
  const targetPhone = phone ? normalizePhone(phone) : '';
  const targetConvId = conversationId ? String(conversationId) : '';
  if (!targetPhone && !targetConvId) return { cancelledCount: 0 };

  let cancelledCount = 0;
  for (const item of queueState.items) {
    if (item.metadata?.ai_response !== true) continue;
    if (item.whatsappMessageId) continue;
    if (item.state === STATES.SENT || item.state === STATES.CANCELLED) continue;
    if (companyId && String(item.companyId) !== String(companyId)) continue;
    if (sessionId && String(item.sessionId) !== String(sessionId)) continue;

    const sameConversation = targetConvId && String(item.metadata?.conversationId || '') === targetConvId;
    const samePhone = targetPhone && normalizePhone(item.phone) === targetPhone;
    if (!sameConversation && !samePhone) continue;

    item.cancelRequested = true;
    item.cancelReason = reason;
    if (item.state === STATES.QUEUED || item.state === STATES.FAILED) {
      item.state = STATES.CANCELLED;
      item.cancelledAt = nowIso();
      item.nextAttemptAt = null;
    }
    item.updatedAt = nowIso();
    cancelledCount++;

    const waker = item._wakeWait || (item.id ? activeWaitWakers.get(item.id) : null);
    if (typeof waker === 'function') {
      try { waker(); } catch (_) {}
    }
  }

  if (cancelledCount > 0) {
    await saveQueueState().catch(() => {});
  }
  return { cancelledCount };
}

function listPending(limit = 100, companyId) {
  const normalizedLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  return queueState.items
    .filter(item => !companyId || item.companyId === companyId)
    .filter((item) => item.state === STATES.QUEUED || item.state === STATES.PROCESSING || item.state === STATES.FAILED)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(0, normalizedLimit)
    .map(cloneItem);
}

function listDeadLetter(limit = 100, companyId) {
  const normalizedLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  return queueState.items
    .filter(item => !companyId || item.companyId === companyId)
    .filter((item) => item.state === STATES.DEAD_LETTER)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, normalizedLimit)
    .map(cloneItem);
}

function findByCorrelation(correlationId, companyId, context = {}) {
  const found = queueState.items.find(item => item.correlationId === correlationId && String(item.companyId) === String(companyId)
    && (!context.sessionId || item.sessionId === context.sessionId)
    && (context.conversationId ? String(item.metadata?.conversationId) === String(context.conversationId) : !context.phone || normalizePhone(item.phone) === normalizePhone(context.phone))
    && item.state !== STATES.CANCELLED && (context.includeUncommitted === true || !uncommittedItems.has(item.id)));
  return found ? cloneItem(found) : null;
}

async function enqueueBatch(payloads, options = {}) {
  if (!Array.isArray(payloads) || !payloads.length) throw new Error('Queue batch must contain at least one item.');
  const prepared = payloads.map(buildQueuedItem);
  for (const item of prepared) {
    if (!item.mediaPath) continue;
    const media = require('./enterprise/media-service');
    const reference = media.normalizeMediaReference(item.mediaPath);
    if (!await media.canAccessMedia(reference, item.companyId)) throw Object.assign(new Error('Arquivo não pertence à empresa da mensagem.'), { code: 'MEDIA_FORBIDDEN', status: 403 });
    const file = await media.findMediaFile(reference);
    if (!file) throw Object.assign(new Error('Arquivo de mídia não encontrado.'), { code: 'MEDIA_UNAVAILABLE', status: 404 });
    item.mediaPath = file;
  }
  // Staging (dedupe + push) is synchronous and happens under the lock; the disk write happens
  // outside it so a burst of N concurrent enqueues shares coalesced writes instead of N serial ones.
  const stage = async () => {
    const added = [];
    const accepted = prepared.map(item => {
      const session = sessionManager.getSession(item.sessionId);
      const connected = Boolean(session?.sock && String(session.status || '').toLowerCase() === 'connected'
        && session.systemConnected !== false);
      const isManual = isExemptFromAutomationPause(item);
      item.sessionResumeApproved = (connected && options.approvedSessionPause === true) || isManual;
      item.sessionPaused = Boolean(!connected || (session?.automationPaused === true && !item.sessionResumeApproved && !isManual));
      const existing = findByCorrelation(item.correlationId, item.companyId, { sessionId: item.sessionId, conversationId: item.metadata?.conversationId, phone: item.phone, includeUncommitted: true });
      if (existing) return existing;
      added.push(item);
      uncommittedItems.add(item.id);
      queueState.items.push(item);
      return item;
    });
    return { added, accepted };
  };
  const staged = enqueueLock.then(stage, stage);
  enqueueLock = staged.catch(() => {});
  const { added, accepted } = await staged;
  try {
    if (added.length) await saveQueueState();
  } catch (error) {
    const ids = new Set(added.map(item => item.id));
    queueState.items = queueState.items.filter(item => !ids.has(item.id));
    throw error;
  } finally {
    for (const item of added) uncommittedItems.delete(item.id);
  }
  if (added.length) {
    scheduleNextWorkerTick();
    queueMicrotask(() => processOneItem().catch(error => console.error('[OUTBOUND_QUEUE] Immediate worker cycle failed:', error.message)));
  }
  return accepted.map(cloneItem);
}

async function enqueue(payload = {}) {
  return (await enqueueBatch([payload]))[0];
}

async function enqueueReviewed(payload = {}) {
  return (await enqueueBatch([payload], { approvedSessionPause: true }))[0];
}

async function enqueueReviewedBatch(payloads = []) {
  return enqueueBatch(payloads, { approvedSessionPause: true });
}

async function cancelFlowItems({ companyId, sessionId, conversationId, phone }) {
  if (!companyId) throw new Error('Company is required to cancel a flow.');
  let cancelled = 0;
  const targetPhone = phone ? normalizePhone(phone) : null;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || !item.metadata?.isFlowStep) continue;
    if (sessionId && item.sessionId && sessionId !== 'default' && item.sessionId !== 'default' && item.sessionId !== sessionId) continue;
    if (conversationId && String(item.metadata?.conversationId) !== String(conversationId)) continue;
    if (targetPhone && normalizePhone(item.phone) !== targetPhone) continue;
    if (!conversationId && !targetPhone) continue;
    if (![STATES.QUEUED, STATES.FAILED, STATES.PROCESSING].includes(item.state)) continue;
    item.cancelRequested = true;
    if (item.state !== STATES.PROCESSING) item.state = STATES.CANCELLED;
    item.cancelledAt = nowIso();
    item.updatedAt = nowIso();
    cancelled++;
  }
  if (cancelled) await saveQueueState();
  return cancelled;
}

async function pauseFlowItems({ companyId, sessionId, conversationId, phone }) {
  if (!companyId) throw new Error('Company is required to pause a flow.');
  let paused = 0;
  const targetPhone = phone ? normalizePhone(phone) : null;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || !item.metadata?.isFlowStep) continue;
    if (sessionId && item.sessionId && sessionId !== 'default' && item.sessionId !== 'default' && item.sessionId !== sessionId) continue;
    if (conversationId && String(item.metadata?.conversationId) !== String(conversationId)) continue;
    if (targetPhone && normalizePhone(item.phone) !== targetPhone) continue;
    if (!conversationId && !targetPhone) continue;
    if ([STATES.QUEUED, STATES.FAILED].includes(item.state)) {
      item.isPaused = true;
      item.updatedAt = nowIso();
      paused++;
    }
  }
  if (paused) await saveQueueState();
  return paused;
}

async function resumeFlowItems({ companyId, sessionId, conversationId, phone }) {
  if (!companyId) throw new Error('Company is required to resume a flow.');
  let resumed = 0;
  const targetPhone = phone ? normalizePhone(phone) : null;
  for (const item of queueState.items) {
    if (String(item.companyId) !== String(companyId) || !item.metadata?.isFlowStep) continue;
    if (sessionId && item.sessionId && sessionId !== 'default' && item.sessionId !== 'default' && item.sessionId !== sessionId) continue;
    if (conversationId && String(item.metadata?.conversationId) !== String(conversationId)) continue;
    if (targetPhone && normalizePhone(item.phone) !== targetPhone) continue;
    if (!conversationId && !targetPhone) continue;
    if (item.isPaused && !item.sessionPaused) {
      item.isPaused = false;
      item.nextAttemptAt = nowIso();
      item.updatedAt = nowIso();
      resumed++;
    }
  }
  if (resumed) {
    await saveQueueState();
    queueMicrotask(() => processOneItem().catch(error => console.error('[OUTBOUND_QUEUE] Resumed worker cycle failed:', error.message)));
  }
  return resumed;
}

// Timing of the next pending step of a flow run. `currentStep` exposed to the UI = steps already sent.
function getFlowTiming(pendingItems) {
  const next = pendingItems.slice().sort((a, b) => Number(a.metadata?.currentStep || 0) - Number(b.metadata?.currentStep || 0))[0];
  if (!next) return null;
  const at = next.nextAttemptAt ? new Date(next.nextAttemptAt).getTime() : NaN;
  const base = new Date(next.createdAt).getTime();
  const nextSendAt = Number.isFinite(at) && !next.isPaused ? at : null;
  const delayMs = Number(next.metadata?.stepDelayMs);
  const stepDelaySeconds = Number.isFinite(delayMs) && delayMs >= 0 ? Math.round(delayMs / 1000)
    : (Number.isFinite(at) && Number.isFinite(base) ? Math.max(0, Math.round((at - base) / 1000)) : null);
  return { next, nextSendAt, stepDelaySeconds, sent: Math.max(0, Number(next.metadata?.currentStep || 1) - 1) };
}

function getActiveFlow({ companyId, sessionId, conversationId, phone }) {
  const targetPhone = phone ? normalizePhone(phone) : null;
  const pending = queueState.items.filter(item => {
    if (String(item.companyId) !== String(companyId)) return false;
    if (sessionId && item.sessionId && sessionId !== 'default' && item.sessionId !== 'default' && item.sessionId !== sessionId) return false;
    if (!item.metadata?.isFlowStep) return false;
    if (![STATES.QUEUED, STATES.PROCESSING, STATES.FAILED].includes(item.state) || item.cancelRequested) return false;
    const convMatches = Boolean(conversationId && item.metadata?.conversationId && String(item.metadata.conversationId) === String(conversationId));
    const rawItemPhone = String(item.phone || '').replace(/\D/g, '');
    const rawTargetPhone = targetPhone || String(phone || '').replace(/\D/g, '');
    const phoneMatches = Boolean(
      (targetPhone && normalizePhone(item.phone) === targetPhone) ||
      (rawItemPhone && rawTargetPhone && (
        rawItemPhone === rawTargetPhone ||
        rawItemPhone.endsWith(rawTargetPhone.slice(-8)) ||
        rawTargetPhone.endsWith(rawItemPhone.slice(-8))
      ))
    );
    if (!convMatches && !phoneMatches) return false;
    return true;
  });
  const newest = pending.slice().sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))[0];
  if (!newest) return null;
  const timing = getFlowTiming(pending.filter(item => item.metadata.flowRunId === newest.metadata.flowRunId));
  const item = timing.next;
  return { chatId: item.phone, companyId, sessionId: item.sessionId, conversationId: item.metadata.conversationId, flowName: item.metadata.flowName || 'Resposta rápida', flowRunId: item.metadata.flowRunId, currentStep: timing.sent, totalSteps: item.metadata.totalSteps, startedAt: new Date(item.createdAt).getTime(), status: item.state, isPaused: Boolean(item.isPaused), nextSendAt: timing.nextSendAt, stepDelaySeconds: timing.stepDelaySeconds };
}

async function reprocessDeadLetterItem(id, options = {}) {
  const item = queueState.items.find((entry) => entry.id === id && (!options.companyId || entry.companyId === options.companyId));

  if (!item || item.state !== STATES.DEAD_LETTER) {
    throw Object.assign(new Error('Dead letter item not found.'), {
      code: 'DLQ_ITEM_NOT_FOUND',
    });
  }

  item.state = STATES.QUEUED;
  item.isPaused = false;
  const session = sessionManager.getSession(item.sessionId);
  const isManual = isExemptFromAutomationPause(item);
  item.sessionResumeApproved = isManual;
  item.sessionPaused = !isManual && (!session?.sock || String(session.status || '').toLowerCase() !== 'connected'
    || session.systemConnected === false || session.automationPaused === true);
  item.attemptCount = 0;
  item.processingStartedAt = null;
  item.nextAttemptAt = nowIso();
  item.updatedAt = nowIso();
  item.lastFailure = null;

  if (options?.testing && typeof options.testing === 'object') {
    item.testing = {
      ...(item.testing || {}),
      ...options.testing,
    };
  }

  await saveQueueState();
  return cloneItem(item);
}

async function processOneItem() {
  if (activeWorkers >= MAX_CONCURRENT_DISPATCHES) {
    return;
  }

  try {
    const item = pickNextProcessableItem();

    if (!item) {
      return;
    }

    activeWorkers++;
    item.state = STATES.PROCESSING;
    item.processingStartedAt = nowIso();
    item.updatedAt = nowIso();
    await saveQueueState();

    try {
      const executionResult = await executeOutbound(item);

      if (executionResult?.cancelled) {
        item.state = STATES.CANCELLED;
        item.cancelledAt = nowIso();
        item.cancelReason = executionResult.reason || 'ai_disabled';
        item.updatedAt = nowIso();
        item.lastFailure = null;
        await saveQueueState();
        return;
      }

      // Execute actions (like tagging or archiving)
      if (item.actions) {
        try {
          const conversationRepository = require('../src/data/repositories/conversationRepository');
          const conv = await conversationRepository.getConversationByPhone(item.phone, item.companyId, item.sessionId);
          if (conv) {
            const fields = {};
            if (Array.isArray(item.actions.addTags) && item.actions.addTags.length > 0) {
              const currentTags = Array.isArray(conv.tags) ? conv.tags : [];
              fields.tags = Array.from(new Set([...currentTags, ...item.actions.addTags]));
            }
            if (item.actions.archiveContact) {
              fields.status = 'archived';
            }
            if (Object.keys(fields).length > 0) {
              await conversationRepository.updateConversationState(conv.id, fields, item.companyId);
              const io = storeRef?.io || global.io;
              if (io) {
                const decorated = { ...conv, ...fields };
                emitToTenantWithAliases(io, item.companyId, 'conversation:update', decorated, ['conversation_updated', 'conversation-update']);
              }
            }
          }
        } catch (actionErr) {
          console.error('[OUTBOUND_QUEUE] Failed to run step actions:', actionErr.message);
        }
      }

      if (item.metadata?.ai_response && executionResult?.message) {
        const message = executionResult.message;
        const io = storeRef?.io || global.io;
        emitToTenantWithAliases(io, item.companyId, 'ai_response', {
          id: message.id,
          conversationId: message.conversationId,
          chatId: item.phone,
          phone: item.phone,
          sessionId: item.sessionId,
          content: message.content || message.text || item.text,
          text: message.content || message.text || item.text,
          createdAt: message.createdAt || message.timestamp || nowIso(),
          timestamp: message.createdAt || message.timestamp || nowIso(),
          fromMe: true,
          isAI: true,
          status: message.status || 'sent',
          aiProvider: item.metadata.provider,
          aiModel: item.metadata.model,
          aiAgentName: item.metadata.agentName,
          aiResponseTimeMs: item.metadata.responseTimeMs,
          aiPromptTokens: item.metadata.promptTokens,
          aiCompletionTokens: item.metadata.completionTokens,
          aiTotalTokens: item.metadata.totalTokens,
        });
        emitAIResponseProgress(io, {
          companyId: item.companyId,
          conversationId: item.metadata?.conversationId || message.conversationId,
          phone: item.phone,
          sessionId: item.sessionId,
          agentName: item.metadata?.agentName,
          startedAt: item.metadata?.progressStartedAt || item.createdAt,
          status: 'completed',
          message: 'Resposta enviada com sucesso.',
        });
      }
      item.state = STATES.SENT;
      item.sessionPaused = false;
      item.sessionResumeApproved = false;
      item.sentAt = nowIso();
      item.updatedAt = nowIso();
      item.lastFailure = null;

      if (item.metadata?.currentStep && item.metadata?.totalSteps) {
        try {
          const flowTrackerService = require('./flowTrackerService');

          // Dynamically reschedule ALL subsequent pending steps of this flow relative to now
          const pendingFlowSteps = queueState.items
            .filter(other => other !== item && other.companyId === item.companyId
              && other.metadata?.isFlowStep && other.metadata?.flowRunId === item.metadata?.flowRunId
              && [STATES.QUEUED, STATES.FAILED].includes(other.state) && !other.cancelRequested)
            .sort((a, b) => Number(a.metadata?.currentStep || 0) - Number(b.metadata?.currentStep || 0));

          const isTestContext = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID) || process.argv.some(a => a.includes('test'));
          let accumulatedDelayFromNow = 0;
          for (let i = 0; i < pendingFlowSteps.length; i++) {
            const stepItem = pendingFlowSteps[i];
            const rawStepDelay = Number(stepItem.metadata?.stepDelayMs ?? stepItem.metadata?.delayMs ?? 4000);
            const safeBaseDelay = isTestContext ? Math.max(100, rawStepDelay) : Math.max(3500, rawStepDelay);
            const jitterMs = isTestContext ? 0 : Math.floor(Math.random() * 1200) + 500;
            const effectiveDelay = safeBaseDelay + jitterMs;

            accumulatedDelayFromNow += effectiveDelay;
            stepItem.nextAttemptAt = new Date(Date.now() + accumulatedDelayFromNow).toISOString();
            stepItem.updatedAt = nowIso();
          }

          const upcoming = getFlowTiming(queueState.items.filter(other => other !== item && other.companyId === item.companyId
            && other.metadata?.isFlowStep && other.metadata.flowRunId === item.metadata.flowRunId
            && [STATES.QUEUED, STATES.PROCESSING, STATES.FAILED].includes(other.state) && !other.cancelRequested));
          flowTrackerService.updateFlowStep({
            chatId: item.phone,
            companyId: item.companyId,
            sessionId: item.sessionId,
            conversationId: item.metadata.conversationId,
            flowRunId: item.metadata.flowRunId,
            currentStep: item.metadata.currentStep,
            stepDescription: `Etapa ${item.metadata.currentStep} enviada.`,
            status: 'delivered',
            nextSendAt: upcoming?.nextSendAt ?? null,
            stepDelaySeconds: upcoming?.stepDelaySeconds ?? null,
          });
          if (Number(item.metadata.currentStep) >= Number(item.metadata.totalSteps)) {
            flowTrackerService.finishFlow(item.phone, { companyId: item.companyId, sessionId: item.sessionId, conversationId: item.metadata.conversationId, flowRunId: item.metadata.flowRunId });
          }
        } catch (trackerErr) {
          console.error('[OUTBOUND_QUEUE] Failed to update flow tracker:', trackerErr.message);
        }
      }

      await saveQueueState();
    } catch (error) {
      if (error?.code === 'AUTOMATED_REPLY_CANCELLED') {
        item.state = STATES.CANCELLED;
        item.cancelledAt = nowIso();
        item.updatedAt = nowIso();
        item.nextAttemptAt = null;
        await saveQueueState();
        return;
      }
      if (error?.code === 'SESSION_UNAVAILABLE') {
        item.state = STATES.QUEUED;
        item.sessionPaused = true;
        item.sessionResumeApproved = approvedSessionPause;
        item.nextAttemptAt = null;
        item.updatedAt = nowIso();
        item.lastFailure = sanitizeError(error);
        await saveQueueState();
        return;
      }
      item.attemptCount = Number(item.attemptCount || 0) + 1;
      const failure = sanitizeError(error);
      // A transport timeout is ambiguous: WhatsApp may have accepted the
      // message even though the local request did not receive its response.
      // Retrying can deliver the same message twice.
      const ambiguousTimeout = /whatsapp send timeout|connection closed|timed?out|econnreset|socket hang up/i.test(
        `${failure.code || ''} ${failure.message || ''}`,
      );
      if (item.transportDelivered || ambiguousTimeout) {
        error.nonRetryable = true;
        failure.nonRetryable = true;
        console.warn(`[OUTBOUND_QUEUE] Send marked non-retryable to prevent duplicate delivery correlationId=${item.correlationId || 'n/a'} reason=${failure.message}`);
      }
      item.lastFailure = failure;
      if (item.metadata?.persistedMessageId && storeRef?.databaseEnabled) {
        try {
          await dbQuery('UPDATE messages SET status = $1 WHERE id = $2 AND company_id = $3', ['error', item.metadata.persistedMessageId, item.companyId]);
        } catch (persistError) {
          console.error('[OUTBOUND_QUEUE] Failed to persist manual error status:', persistError.message);
        }
      }
      const io = storeRef?.io || global.io;
      if (io && item.metadata?.persistedMessageId) {
        emitToTenantWithAliases(io, item.companyId, 'message_status', {
          messageId: item.metadata.persistedMessageId,
          status: 'error',
          chatId: item.phone,
          error: failure.message,
        }, ['message:status']);
      }
      if (item.metadata?.ai_response === true) {
        emitAIResponseProgress(storeRef?.io || global.io, {
          companyId: item.companyId,
          conversationId: item.metadata?.conversationId,
          phone: item.phone,
          sessionId: item.sessionId,
          agentName: item.metadata?.agentName,
          startedAt: item.metadata?.progressStartedAt || item.createdAt,
          status: 'failed',
          message: failure.message || 'Falha ao enviar a resposta da IA.',
        });
      }
      const currentHistory = item.failureHistory || [];
      const cappedHistory = currentHistory.length >= 50 ? currentHistory.slice(-49) : currentHistory;
      item.failureHistory = [...cappedHistory, failure];
      item.updatedAt = nowIso();

      if (error?.nonRetryable || item.attemptCount >= Number(item.maxAttempts || DEFAULT_CONFIG.maxAttempts)) {
        item.state = STATES.DEAD_LETTER;
        item.deadLetterAt = nowIso();
        item.nextAttemptAt = null;
        
        if (item.metadata?.currentStep && item.metadata?.totalSteps) {
          try {
            const flowTrackerService = require('./flowTrackerService');
            // Cancel remaining steps of this flow run so no orphaned or broken steps are dispatched
            for (const remaining of queueState.items) {
              if (remaining.companyId === item.companyId &&
                  remaining.metadata?.flowRunId === item.metadata.flowRunId &&
                  Number(remaining.metadata?.currentStep || 0) > Number(item.metadata?.currentStep || 0) &&
                  [STATES.QUEUED, STATES.FAILED].includes(remaining.state)) {
                remaining.state = STATES.CANCELLED;
                remaining.cancelRequested = true;
                remaining.cancelledAt = nowIso();
                remaining.cancelReason = 'preceding_step_dead_letter';
                remaining.updatedAt = nowIso();
              }
            }
            flowTrackerService.cancelFlow(item.phone, { companyId: item.companyId, sessionId: item.sessionId, conversationId: item.metadata.conversationId, flowRunId: item.metadata.flowRunId });
          } catch (e) {}
        }
      } else {
        item.state = STATES.FAILED;
        const delayMs = nextBackoffMs(item.attemptCount);
        item.nextAttemptAt = new Date(Date.now() + delayMs).toISOString();
      }

      await saveQueueState();
    }
  } finally {
    activeWorkers--;
    if (pickNextProcessableItem()) {
      queueMicrotask(() => {
        processOneItem().catch((error) => {
          console.error('[OUTBOUND_QUEUE] Queue drain failed:', error?.message || error);
        });
      });
    } else {
      scheduleNextWorkerTick();
    }
  }
}

function startWorker() {
  if (workerTimer) {
    return;
  }

  workerTimer = setInterval(() => {
    processOneItem().catch((error) => {
      console.error('[OUTBOUND_QUEUE] Worker cycle failed:', error?.message || error);
    });
  }, DEFAULT_CONFIG.pollMs);
  if (workerTimer && typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
}

function stopWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  if (workerWakeupTimer) {
    clearTimeout(workerWakeupTimer);
    workerWakeupTimer = null;
  }
}

// Persisted proof that the system (not the phone) sent a WhatsApp message id; survives restarts
// because queue items (with whatsappMessageId) are stored in the queue file.
function wasSentBySystem(whatsappMessageId) {
  if (!whatsappMessageId) return false;
  const id = String(whatsappMessageId);
  return queueState.items.some((item) => item.whatsappMessageId === id);
}

async function initializeOutboundQueue({ store }) {
  storeRef = store;
  await loadQueueState();
  startWorker();
}

async function shutdownOutboundQueue() {
  stopWorker();
  activeWorkers = 0;
  await saveQueueState();
}

module.exports = {
  STATES,
  enqueue,
  enqueueBatch,
  enqueueReviewed,
  enqueueReviewedBatch,
  findByCorrelation,
  cancelFlowItems,
  pauseFlowItems,
  pauseSessionItems,
  resumeSessionItems,
  listSessionPausedItems,
  resumeContactItems,
  cancelContactItems,
  cancelPendingAiItems,
  resumeFlowItems,
  getActiveFlow,
  findById: (id, companyId) => { const item = queueState.items.find(entry => entry.id === id && entry.companyId === companyId); return item ? cloneItem(item) : null; },
  initializeOutboundQueue,
  wasSentBySystem,
  listDeadLetter,
  listPending,
  processOneItem,
  reprocessDeadLetterItem,
  shutdownOutboundQueue,
};
