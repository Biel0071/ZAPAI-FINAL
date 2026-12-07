const db = require('../src/infrastructure/config/database');

let lastMetricsSnapshot = {
  generatedAt: null,
  activeConversations: 0,
  connectedSessions: 0,
  messagesProcessed: 0,
  messagesToday: 0,
  aiResponses: 0,
  totalConversations: 0,
  totalMessages: 0,
  uptime: 0,
};
let metricsRecalcInFlight = null;
let lastDbMetricsAt = 0;

const isProduction = String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
const MIN_DB_METRICS_INTERVAL_MS = Math.max(
  10_000,
  Number(process.env.METRICS_MIN_DB_INTERVAL_MS) || (isProduction ? 30_000 : 120_000)
);

function buildMetricsSnapshot(store = {}) {
  const conversations = Array.isArray(store.conversations) ? store.conversations : [];
  const messages = Array.isArray(store.messages) ? store.messages : [];
  const openConversations = conversations.filter((item) => item.status !== 'closed').length;
  const connectedSessions = Array.from(store.sessionManager?.sessions?.values?.() || []).filter(
    (session) => session?.status === 'connected'
  ).length;

  return {
    activeConversations: openConversations,
    connectedSessions,
    generatedAt: new Date().toISOString(),
    messagesProcessed: messages.length,
    messagesToday: messages.filter((item) => {
      const createdAt = new Date(item.created_at || item.createdAt || item.timestamp || 0);
      return Number.isFinite(createdAt.getTime()) && createdAt.toDateString() === new Date().toDateString();
    }).length,
    aiResponses: messages.filter((item) => item?.source === 'ai' || item?.isAI === true || item?.sender === 'ai').length,
    totalConversations: conversations.length,
    totalMessages: messages.length,
    uptime: Number(process.uptime().toFixed(3)),
  };
}

function getMetrics(store = {}) {
  return store.metricsSnapshot || lastMetricsSnapshot || buildMetricsSnapshot(store);
}

function persistMetricsSnapshot(store, snapshot) {
  lastMetricsSnapshot = {
    ...snapshot,
  };

  if (store) {
    store.metricsSnapshot = snapshot;
  }

  return snapshot;
}

function emitMetrics(store, snapshot) {
  const io = store?.io || global.io;

  if (!io) {
    return;
  }

  io.emit('metrics.updated', snapshot);
  io.emit('metrics_update', snapshot);
  io.emit('analytics_update', snapshot);
  io.emit('dashboard_update', snapshot);
}

const scopedMetricsCache = new Map();
const scopedInFlight = new Map();

async function recalcMetricsFromDB(store = {}, options = {}) {
  const sessionId = options.sessionId || null;
  const isFiltered = Boolean(sessionId && sessionId !== 'all');
  const defaultCompanyId = String(store?.activeCompanyId || process.env.DEFAULT_COMPANY_ID || 'default').trim() || 'default';
  const companyId = String(options.companyId || defaultCompanyId).trim() || 'default';
  const isTenantScoped = Boolean(options.companyId && companyId !== defaultCompanyId);
  const scopeKey = `${companyId}:${isFiltered ? sessionId : 'all'}`;

  if (!store?.databaseEnabled) {
    const snapshot = buildMetricsSnapshot(store);
    if (!isFiltered && !isTenantScoped) {
      persistMetricsSnapshot(store, snapshot);
      emitMetrics(store, snapshot);
    }
    return snapshot;
  }

  const now = Date.now();
  if (!isFiltered && !isTenantScoped && options.force !== true && store.metricsSnapshot && (now - lastDbMetricsAt) < MIN_DB_METRICS_INTERVAL_MS) {
    return store.metricsSnapshot;
  }

  const cachedScoped = scopedMetricsCache.get(scopeKey);
  if (options.force !== true && cachedScoped && (now - cachedScoped.at) < MIN_DB_METRICS_INTERVAL_MS) {
    return cachedScoped.snapshot;
  }

  if (!isFiltered && !isTenantScoped && metricsRecalcInFlight) {
    return metricsRecalcInFlight;
  }

  if (scopedInFlight.has(scopeKey)) {
    return scopedInFlight.get(scopeKey);
  }

  const fetchFunc = async () => {
    const connectedSessions = Array.from(store.sessionManager?.sessions?.values?.() || []).filter(
      (session) => session?.status === 'connected'
    ).length;

    let conversationQuery = 'SELECT COUNT(*)::int AS total FROM conversations WHERE company_id = $1';
    let messageQuery = 'SELECT COUNT(*)::int AS total FROM messages WHERE company_id = $1';
    let messagesTodayQuery = "SELECT COUNT(*)::int AS total FROM messages WHERE company_id = $1 AND created_at >= CURRENT_DATE";
    let aiResponsesQuery = "SELECT COUNT(*)::int AS total FROM messages WHERE company_id = $1 AND LOWER(COALESCE(sender, '')) IN ('ai', 'bot', 'assistant')";
    let openConversationQuery = 'SELECT COUNT(*)::int AS total FROM conversations WHERE company_id = $1 AND status <> $2';

    const convParams = [companyId];
    const msgParams = [companyId];
    const todayParams = [companyId];
    const aiParams = [companyId];
    const openParams = [companyId, 'closed'];

    if (isFiltered) {
      const normalizedSess = String(sessionId).trim();
      const lowerSess = normalizedSess.toLowerCase();
      const isMainAlias = lowerSess === 'main' || lowerSess === 'default';
      const sessionClause2 = isMainAlias
        ? " AND (session_id = $2 OR session_id IS NULL OR session_id = '')"
        : ' AND session_id = $2';
      const sessionClause3 = isMainAlias
        ? " AND (session_id = $3 OR session_id IS NULL OR session_id = '')"
        : ' AND session_id = $3';

      conversationQuery += sessionClause2;
      convParams.push(normalizedSess);

      messageQuery += sessionClause2;
      msgParams.push(normalizedSess);

      messagesTodayQuery += sessionClause2;
      todayParams.push(normalizedSess);

      aiResponsesQuery += sessionClause2;
      aiParams.push(normalizedSess);

      openConversationQuery += sessionClause3;
      openParams.push(normalizedSess);
    }

    const [conversationCount, messageCount, messagesTodayCount, aiResponsesCount, openConversationCount] = await Promise.all([
      db.query(conversationQuery, convParams),
      db.query(messageQuery, msgParams),
      db.query(messagesTodayQuery, todayParams),
      db.query(aiResponsesQuery, aiParams),
      db.query(openConversationQuery, openParams),
    ]);

    const snapshot = {
      activeConversations: Number(openConversationCount.rows?.[0]?.total) || 0,
      connectedSessions,
      generatedAt: new Date().toISOString(),
      messagesProcessed: Number(messageCount.rows?.[0]?.total) || 0,
      messagesToday: Number(messagesTodayCount.rows?.[0]?.total) || 0,
      aiResponses: Number(aiResponsesCount.rows?.[0]?.total) || 0,
      totalConversations: Number(conversationCount.rows?.[0]?.total) || 0,
      totalMessages: Number(messageCount.rows?.[0]?.total) || 0,
      uptime: Number(process.uptime().toFixed(3)),
    };

    scopedMetricsCache.set(scopeKey, { at: Date.now(), snapshot });

    if (!isFiltered && !isTenantScoped) {
      lastDbMetricsAt = Date.now();
      persistMetricsSnapshot(store, snapshot);
      emitMetrics(store, snapshot);
    }

    return snapshot;
  };

  const promise = fetchFunc().finally(() => {
    scopedInFlight.delete(scopeKey);
    if (!isFiltered && !isTenantScoped) {
      metricsRecalcInFlight = null;
    }
  });

  scopedInFlight.set(scopeKey, promise);
  if (!isFiltered && !isTenantScoped) {
    metricsRecalcInFlight = promise;
  }

  return promise;
}

function startMetricsTracking(store, options = {}) {
  const intervalMs = Math.max(
    30_000,
    Number(options.intervalMs) || Number(process.env.METRICS_TRACKING_INTERVAL_MS) || (isProduction ? 30_000 : 120_000)
  );

  const run = async () => {
    try {
      await recalcMetricsFromDB(store, { force: true });
    } catch (error) {
      console.error('[METRICS] recalcMetricsFromDB failed:', error?.message || error);

      const snapshot = persistMetricsSnapshot(store, buildMetricsSnapshot(store));
      emitMetrics(store, snapshot);
    }
  };

  run();
  const timer = setInterval(() => {
    run();
  }, intervalMs);

  return {
    stop() {
      clearInterval(timer);
    },
  };
}

module.exports = {
  buildMetricsSnapshot,
  getMetrics,
  recalcMetricsFromDB,
  startMetricsTracking,
};
