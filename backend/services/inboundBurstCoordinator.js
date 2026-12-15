'use strict';

const outboundQueueService = require('./outboundQueueService');
const { emitAIResponseProgress } = require('./aiResponseProgressService');

const DEFAULT_BURST_DEBOUNCE_MS = Math.max(250, Number(process.env.AI_BURST_DEBOUNCE_MS || 2600));
const BURST_IDLE_EXPIRY_MS = 10 * 60 * 1000;
const MAX_BURST_FRAGMENTS = 12;

const burstStates = new Map();

function buildBurstKey({ companyId = 'default', sessionId = 'default', conversationId = '', phone = '' } = {}) {
  const scope = conversationId || String(phone || '').replace(/\D+/g, '') || String(phone || 'unknown');
  return `${companyId || 'default'}:${sessionId || 'default'}:${scope}`;
}

function getOrCreateState(key) {
  let state = burstStates.get(key);
  if (!state) {
    state = {
      key,
      epoch: 0,
      dispatchedEpoch: 0,
      unansweredTexts: [],
      firstArrivalAt: 0,
      lastArrivalAt: 0,
      latestCtx: null,
      timer: null,
      inFlight: false,
      pendingRerun: false,
      executeAutomation: null,
      waiters: [],
    };
    burstStates.set(key, state);
  }
  return state;
}

function resolveWaiters(waiters, payload) {
  while (waiters.length > 0) {
    const resolve = waiters.shift();
    try {
      resolve(payload);
    } catch (_) {}
  }
}

function isBurstEpochStale(key, epoch) {
  if (!key || !epoch) return false;
  const state = burstStates.get(key);
  if (!state) return false;
  return state.epoch !== epoch;
}

function markBurstDispatched(key, epoch) {
  if (!key) return;
  const state = burstStates.get(key);
  if (!state) return;
  const numericEpoch = Number(epoch || 0);
  if (numericEpoch > state.dispatchedEpoch) {
    state.dispatchedEpoch = numericEpoch;
  }
  if (!state.inFlight && !state.timer && state.dispatchedEpoch >= state.epoch) {
    state.unansweredTexts = [];
    state.pendingRerun = false;
  }
}

function getBurstState(key) {
  const state = burstStates.get(key);
  if (!state) return null;
  return {
    key: state.key,
    epoch: state.epoch,
    dispatchedEpoch: state.dispatchedEpoch,
    unansweredTexts: [...state.unansweredTexts],
    inFlight: state.inFlight,
    pendingRerun: state.pendingRerun,
  };
}

function clearAllBursts() {
  for (const state of burstStates.values()) {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    resolveWaiters(state.waiters, { cancelled: true, reason: 'cleared' });
  }
  burstStates.clear();
}

async function runBurstEpoch(state) {
  const capturedEpoch = state.epoch;
  const burstTexts = [...state.unansweredTexts];
  const combinedText = burstTexts.join('\n').trim();
  const ctx = state.latestCtx;
  if (!ctx || !combinedText) {
    const waiters = state.waiters.splice(0);
    resolveWaiters(waiters, { success: false, reason: 'empty_burst', epoch: capturedEpoch });
    return;
  }

  state.inFlight = true;
  state.pendingRerun = false;

  let runner = state.executeAutomation;
  if (typeof runner !== 'function') {
    runner = require('./automationEngine').processMessage;
  }

  let runResult = null;
  let runError = null;
  try {
    const nextPayload = {
      ...(ctx.payload || {}),
      text: combinedText,
      burstTexts,
      burstMessagesCount: burstTexts.length,
      burstStartedAt: state.firstArrivalAt,
      burstKey: state.key,
      burstEpoch: capturedEpoch,
    };
    runResult = await runner({
      ...ctx,
      payload: nextPayload,
    });
  } catch (err) {
    runError = err;
    console.error('[InboundBurstCoordinator] Execution failed:', err?.message || err);
  } finally {
    state.inFlight = false;
    const superseded = state.epoch !== capturedEpoch || state.pendingRerun;
    if (superseded && !state.timer) {
      state.pendingRerun = false;
      state.timer = setTimeout(() => {
        state.timer = null;
        void runBurstEpoch(state);
      }, 120);
      return;
    }

    if (!superseded) {
      if (runError || (runResult && runResult.success === false)) {
        // Nothing was queued (paused/no_agent/error): do not stall future turns with old text
        state.dispatchedEpoch = Math.max(state.dispatchedEpoch, capturedEpoch);
        state.unansweredTexts = [];
      }
      const waiters = state.waiters.splice(0);
      resolveWaiters(waiters, {
        ...(runResult && typeof runResult === 'object' ? runResult : {}),
        groupedCount: burstTexts.length,
        combinedText,
        epoch: capturedEpoch,
        error: runError ? runError.message : undefined,
      });
    }
  }
}

async function scheduleInboundMessage({
  payload = {},
  conversation = null,
  store = null,
  sock = null,
  sessionId = null,
  debounceMs,
  executeAutomation = null,
  fireAndForget = false,
} = {}) {
  const companyId = conversation?.company_id || conversation?.companyId || payload?.companyId || 'default';
  const resolvedSessionId = sessionId || conversation?.sessionId || conversation?.session_id || 'default';
  const conversationId = conversation?.id || payload?.conversationId || '';
  const phone = payload?.phone || conversation?.phone || '';
  const rawText = String(payload?.text || '').trim();
  const normalizedFragment = rawText || (payload?.mediaType ? `[${payload.mediaType}]` : '');

  if (!normalizedFragment) {
    return { skipped: true, reason: 'empty_inbound_text' };
  }

  const key = buildBurstKey({ companyId, sessionId: resolvedSessionId, conversationId, phone });
  const state = getOrCreateState(key);

  let cancelledCount = 0;
  try {
    const cancelRes = await outboundQueueService.cancelPendingAiItems({
      companyId,
      sessionId: resolvedSessionId,
      phone,
      conversationId,
      reason: 'superseded_by_customer_burst',
    });
    cancelledCount = Number(cancelRes?.cancelledCount || 0);
  } catch (_) {}

  const now = Date.now();
  const expired = state.lastArrivalAt > 0 && (now - state.lastArrivalAt) > BURST_IDLE_EXPIRY_MS;
  const previousHandled = state.dispatchedEpoch >= state.epoch && !state.inFlight && !state.timer && cancelledCount === 0;
  if (expired || previousHandled || state.unansweredTexts.length === 0) {
    state.unansweredTexts = [];
    state.firstArrivalAt = now;
  }

  state.lastArrivalAt = now;
  state.unansweredTexts.push(normalizedFragment);
  if (state.unansweredTexts.length > MAX_BURST_FRAGMENTS) {
    state.unansweredTexts = state.unansweredTexts.slice(-MAX_BURST_FRAGMENTS);
  }

  state.epoch += 1;
  state.latestCtx = { payload, conversation, store, sock, sessionId: resolvedSessionId };
  if (typeof executeAutomation === 'function') {
    state.executeAutomation = executeAutomation;
  } else {
    state.executeAutomation = null;
  }

  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (state.inFlight) {
    state.pendingRerun = true;
  }

  const io = store?.io || global.io;
  emitAIResponseProgress(io, {
    companyId,
    conversationId,
    phone,
    sessionId: resolvedSessionId,
    startedAt: new Date(state.firstArrivalAt).toISOString(),
    status: 'analyzing',
    message: state.unansweredTexts.length > 1
      ? `Agrupando ${state.unansweredTexts.length} mensagens do cliente para resposta única.`
      : 'Aguardando conclusão da mensagem do cliente.',
  });

  const waitMs = debounceMs !== undefined ? Math.max(0, Number(debounceMs) || 0) : DEFAULT_BURST_DEBOUNCE_MS;

  const armTimer = () => {
    state.timer = setTimeout(() => {
      state.timer = null;
      if (state.inFlight) {
        state.pendingRerun = true;
        return;
      }
      void runBurstEpoch(state);
    }, waitMs);
  };

  if (fireAndForget) {
    armTimer();
    return { scheduled: true, key, epoch: state.epoch, groupedCount: state.unansweredTexts.length };
  }

  return new Promise((resolve) => {
    state.waiters.push(resolve);
    armTimer();
  });
}

module.exports = {
  DEFAULT_BURST_DEBOUNCE_MS,
  buildBurstKey,
  scheduleInboundMessage,
  isBurstEpochStale,
  markBurstDispatched,
  getBurstState,
  clearAllBursts,
};
