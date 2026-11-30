const analyticsService = require('../../../services/analyticsService');
const metricsTracker = require('../../../services/metricsTracker');
const { getCompanyId } = require('../../../services/tenantContext');

const rangeMetricsCache = new Map();
const RANGE_METRICS_TTL_MS = 10_000;

function getStore(req) {
  return req.app.locals.store;
}

function getSummary(req, res) {
  try {
    const sessionId = req.query.sessionId || req.query.session_id || null;
    const summary = analyticsService.buildAnalyticsSummary(getStore(req), sessionId, getCompanyId(req));
    return res.status(200).json(summary);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load analytics summary.' });
  }
}

async function getMetrics(req, res) {
  try {
    const store = getStore(req);
    const sessionId = req.query.sessionId || req.query.session_id || null;

    const companyId = getCompanyId(req);
    if (req.query.start || req.query.end) {
      const start = req.query.start ? new Date(String(req.query.start)) : new Date(0);
      const end = req.query.end ? new Date(String(req.query.end)) : new Date();
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
        return res.status(400).json({ error: 'Período inválido.' });
      }
      const cacheKey = `${companyId}:${sessionId || '*'}:${start.toISOString()}:${end.toISOString()}`;
      const isForced = req.query.force === 'true' || req.query.force === '1';
      const cached = rangeMetricsCache.get(cacheKey);
      if (!isForced && cached && (Date.now() - cached.timestamp < RANGE_METRICS_TTL_MS)) {
        return res.json(cached.payload);
      }

      const { pool } = require('../../infrastructure/config/database');
      if (sessionId) {
        const owned = await pool.query('SELECT 1 FROM sessions WHERE company_id=$1 AND session_id=$2 AND status<>\'deleted\'', [companyId, sessionId]);
        if (!owned.rowCount) return res.status(404).json({ error: 'Conexão não encontrada.' });
      }
      const params = [companyId, sessionId, start.toISOString(), end.toISOString()];
      const [messageRows, conversationRows, openQueueRows, connectedRows, memoryRows] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS messages,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(sender, '')) IN ('ai','bot','assistant') OR message_origin='ai')::int AS ai_responses,
          COUNT(DISTINCT conversation_id)::int AS active_chats
          FROM messages WHERE company_id=$1 AND ($2::text IS NULL OR session_id=$2)
          AND (COALESCE(timestamp, created_at) AT TIME ZONE 'UTC') >= $3::timestamptz
          AND (COALESCE(timestamp, created_at) AT TIME ZONE 'UTC') <= $4::timestamptz`, params),
        pool.query(`SELECT COUNT(*)::int AS conversations,COUNT(DISTINCT lead_id)::int AS leads
          FROM conversations WHERE company_id=$1 AND ($2::text IS NULL OR session_id=$2)
          AND COALESCE(last_message_at, updated_at AT TIME ZONE 'UTC', created_at AT TIME ZONE 'UTC') >= $3::timestamptz
          AND COALESCE(last_message_at, updated_at AT TIME ZONE 'UTC', created_at AT TIME ZONE 'UTC') <= $4::timestamptz`, params),
        pool.query(`SELECT COUNT(*)::int AS open_conversations
          FROM conversations WHERE company_id=$1 AND ($2::text IS NULL OR session_id=$2)
          AND LOWER(COALESCE(status, 'open')) NOT IN ('archived', 'closed', 'deleted', 'resolved')`, [companyId, sessionId]),
        pool.query(`SELECT COUNT(*)::int AS sessions FROM sessions WHERE company_id=$1 AND status='connected' AND ($2::text IS NULL OR session_id=$2)`, [companyId, sessionId]),
        pool.query(`SELECT COUNT(*)::int AS count FROM agent_memory_nodes WHERE ($1::text IS NULL OR company_id=$1)`, [companyId]).catch(() => ({ rows: [{ count: 0 }] })),
      ]);
      const messages = messageRows.rows[0];
      const conversations = conversationRows.rows[0];
      const openConversations = Number(openQueueRows.rows[0]?.open_conversations ?? 0);
      let aiMemories = Number(memoryRows.rows[0]?.count ?? 0);
      if (aiMemories === 0) {
        try {
          const fallbackRes = await pool.query(`SELECT COUNT(*)::int AS count FROM conversation_memories WHERE ($1::text IS NULL OR company_id=$1)`, [companyId]);
          aiMemories = Number(fallbackRes?.rows?.[0]?.count ?? 0);
        } catch { /* ignore */ }
      }
      const payload = {
        messagesToday: messages.messages,
        messages: messages.messages,
        aiResponses: messages.ai_responses,
        activeChats: messages.active_chats,
        openConversations,
        inboxQueue: openConversations,
        totalConversations: conversations.conversations,
        newLeads: conversations.leads,
        leads: conversations.leads,
        sessions: connectedRows.rows[0].sessions,
        aiMemories,
        generatedAt: new Date().toISOString(),
      };
      rangeMetricsCache.set(cacheKey, { payload, timestamp: Date.now() });
      if (rangeMetricsCache.size > 200) {
        const oldest = rangeMetricsCache.keys().next().value;
        if (oldest) rangeMetricsCache.delete(oldest);
      }
      return res.json(payload);
    }
    const isForced = req.query.force === 'true' || req.query.force === '1';
    const snapshot = await metricsTracker.recalcMetricsFromDB(store, {
      companyId,
      force: isForced,
      sessionId,
    });
    let aiMemories = 0;
    try {
      const { pool } = require('../../infrastructure/config/database');
      const memRes = await pool.query('SELECT COUNT(*)::int AS count FROM agent_memory_nodes WHERE ($1::text IS NULL OR company_id=$1)', [companyId]);
      aiMemories = Number(memRes.rows[0]?.count ?? 0);
      if (aiMemories === 0) {
        const fallbackRes = await pool.query('SELECT COUNT(*)::int AS count FROM conversation_memories WHERE ($1::text IS NULL OR company_id=$1)', [companyId]);
        aiMemories = Number(fallbackRes.rows[0]?.count ?? 0);
      }
    } catch { /* ignore */ }

    return res.status(200).json({
      activeConversations: Number(snapshot?.activeConversations) || 0,
      activeChats: Number(snapshot?.activeConversations) || 0,
      openConversations: Number(snapshot?.activeConversations) || 0,
      inboxQueue: Number(snapshot?.activeConversations) || 0,
      aiResponses: Number(snapshot?.aiResponses) || 0,
      generatedAt: snapshot?.generatedAt || new Date().toISOString(),
      leads: Number(snapshot?.totalConversations) || 0,
      messages: Number(snapshot?.messagesToday) || 0,
      messagesToday: Number(snapshot?.messagesToday) || 0,
      sessions: Number(snapshot?.connectedSessions) || 0,
      totalConversations: Number(snapshot?.totalConversations) || 0,
      totalMessages: Number(snapshot?.totalMessages) || 0,
      aiMemories,
      tenantId: companyId,
      uptime: Number(snapshot?.uptime) || 0,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load metrics.' });
  }
}

function getDashboard(req, res) {
  try {
    const sessionId = req.query.sessionId || req.query.session_id || null;
    const summary = analyticsService.buildAnalyticsSummary(getStore(req), sessionId, getCompanyId(req));
    return res.status(200).json({
      charts: summary?.charts || { daily: [] },
      metrics: {
        leads: Number(summary?.metrics?.leads) || 0,
        messages: Number(summary?.metrics?.messages) || 0,
        sessions: Number(summary?.metrics?.sessions) || 0,
      },
      resolvedConversations: Number(summary?.resolvedConversations) || 0,
      responseRate: Number(summary?.responseRate) || 0,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load dashboard.' });
  }
}

module.exports = {
  getDashboard,
  getMetrics,
  getSummary,
};
