const analyticsService = require('../../../services/analyticsService');
const metricsTracker = require('../../../services/metricsTracker');
const { getCompanyId } = require('../../../services/tenantContext');
const {
  DDD_METADATA,
  REGION_COORDINATES,
  normalizePhoneDdd,
  parseNotesGeo,
  isLeadClosed,
  isLeadInDecision,
  classifyLeadTemperature,
} = require('../../../services/geo/brazilDddMetadata');

const rangeMetricsCache = new Map();
const RANGE_METRICS_TTL_MS = 10_000;

function getStore(req) {
  return req.app.locals.store;
}

function normalizeSessionParam(raw) {
  const value = String(raw || '').trim();
  if (!value || value.toLowerCase() === 'all') return null;
  return value;
}

function isMainSessionAlias(sessionId) {
  const normalized = String(sessionId || '').trim().toLowerCase();
  return normalized === 'main' || normalized === 'default';
}

function parseTimeMinutes(value) {
  const str = String(value || '').trim();
  const match = str.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function resolveDashboardWindow(query = {}) {
  const dateRange = String(query.dateRange || 'all').trim().toLowerCase() || 'all';
  const rawStart = query.startDate || query.start || null;
  const rawEnd = query.endDate || query.end || null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let start = null;
  let end = null;

  if (dateRange === 'today' || dateRange === 'day') {
    start = startOfToday;
    end = now;
  } else if (dateRange === 'yesterday') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    end = new Date(startOfToday.getTime() - 1);
  } else if (dateRange === '7days') {
    start = new Date(now.getTime() - 7 * 86_400_000);
    end = now;
  } else if (dateRange === '15days') {
    start = new Date(now.getTime() - 15 * 86_400_000);
    end = now;
  } else if (dateRange === '30days') {
    start = new Date(now.getTime() - 30 * 86_400_000);
    end = now;
  } else if (dateRange === '90days') {
    start = new Date(now.getTime() - 90 * 86_400_000);
    end = now;
  } else if (dateRange === 'hour') {
    start = new Date(now.getTime() - 3_600_000);
    end = now;
  } else if (dateRange === 'week') {
    start = new Date(startOfToday);
    start.setDate(startOfToday.getDate() - ((startOfToday.getDay() + 6) % 7));
    end = now;
  } else if (dateRange === 'month') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = now;
  } else if (dateRange === 'year') {
    start = new Date(now.getFullYear(), 0, 1);
    end = now;
  } else if (dateRange === 'custom') {
    if (rawStart) {
      const str = String(rawStart).trim();
      start = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00`) : new Date(str);
    }
    if (rawEnd) {
      const str = String(rawEnd).trim();
      end = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T23:59:59.999`) : new Date(str);
    }
  } else if (rawStart || rawEnd) {
    if (rawStart) {
      const str = String(rawStart).trim();
      start = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00`) : new Date(str);
    }
    if (rawEnd) {
      const str = String(rawEnd).trim();
      end = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T23:59:59.999`) : new Date(str);
    }
  }

  if (start && !Number.isFinite(start.getTime())) {
    return { error: 'Data inicial inválida.' };
  }
  if (end && !Number.isFinite(end.getTime())) {
    return { error: 'Data final inválida.' };
  }
  if (start && end && start > end) {
    return { error: 'Período inválido.' };
  }

  const startMinutes = parseTimeMinutes(query.timeStart);
  const endMinutes = parseTimeMinutes(query.timeEnd);

  return { dateRange, start, end, startMinutes, endMinutes };
}

function getSummary(req, res) {
  try {
    const sessionId = normalizeSessionParam(req.query.sessionId || req.query.session_id);
    const summary = analyticsService.buildAnalyticsSummary(getStore(req), sessionId, getCompanyId(req));
    return res.status(200).json(summary);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load analytics summary.' });
  }
}

async function getMetrics(req, res) {
  try {
    const store = getStore(req);
    const sessionId = normalizeSessionParam(req.query.sessionId || req.query.session_id);
    const isMainAlias = isMainSessionAlias(sessionId);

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
      const sessionCondition = isMainAlias
        ? "($2::text IS NULL OR session_id=$2 OR session_id IS NULL OR session_id = '')"
        : '($2::text IS NULL OR session_id=$2)';
      const params = [companyId, sessionId, start.toISOString(), end.toISOString()];
      const [messageRows, conversationRows, openQueueRows, connectedRows, memoryRows] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS messages,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(sender, '')) IN ('ai','bot','assistant') OR message_origin='ai')::int AS ai_responses,
          COUNT(DISTINCT conversation_id)::int AS active_chats
          FROM messages WHERE company_id=$1 AND ${sessionCondition}
          AND (COALESCE(timestamp, created_at) AT TIME ZONE 'UTC') >= $3::timestamptz
          AND (COALESCE(timestamp, created_at) AT TIME ZONE 'UTC') <= $4::timestamptz`, params),
        pool.query(`SELECT COUNT(*)::int AS conversations,COUNT(DISTINCT lead_id)::int AS leads
          FROM conversations WHERE company_id=$1 AND ${sessionCondition}
          AND COALESCE(last_message_at, updated_at AT TIME ZONE 'UTC', created_at AT TIME ZONE 'UTC') >= $3::timestamptz
          AND COALESCE(last_message_at, updated_at AT TIME ZONE 'UTC', created_at AT TIME ZONE 'UTC') <= $4::timestamptz`, params),
        pool.query(`SELECT COUNT(*)::int AS open_conversations
          FROM conversations WHERE company_id=$1 AND ${sessionCondition}
          AND LOWER(COALESCE(status, 'open')) NOT IN ('archived', 'closed', 'deleted', 'resolved')`, [companyId, sessionId]),
        pool.query(`SELECT COUNT(*)::int AS sessions FROM sessions WHERE company_id=$1 AND status='connected' AND ${sessionCondition}`, [companyId, sessionId]),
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
    const sessionId = normalizeSessionParam(req.query.sessionId || req.query.session_id);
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

async function getDashboardSummary(req, res) {
  try {
    const companyId = getCompanyId(req);
    const sessionId = normalizeSessionParam(req.query.sessionId || req.query.session_id);
    const windowInfo = resolveDashboardWindow(req.query || {});
    if (windowInfo.error) {
      return res.status(400).json({ error: windowInfo.error });
    }

    const { pool } = require('../../infrastructure/config/database');
    const params = [companyId];
    let sessionClause = '';
    if (sessionId) {
      params.push(sessionId);
      if (isMainSessionAlias(sessionId)) {
        sessionClause = ` AND (c.session_id = $${params.length} OR c.session_id IS NULL OR c.session_id = '')`;
      } else {
        sessionClause = ` AND c.session_id = $${params.length}`;
      }
    }

    const activityExpr = 'COALESCE(c.last_message_at, c.updated_at, c.created_at)';
    let dateClause = '';
    if (windowInfo.start) {
      params.push(windowInfo.start.toISOString());
      dateClause += ` AND ${activityExpr} >= $${params.length}::timestamptz`;
    }
    if (windowInfo.end) {
      params.push(windowInfo.end.toISOString());
      dateClause += ` AND ${activityExpr} <= $${params.length}::timestamptz`;
    }

    const sql = `
      SELECT
        c.id,
        c.remote_jid,
        c.status,
        c.archived,
        c.lead_temperature,
        c.funnel_stage,
        c.tags,
        c.notes,
        c.session_id,
        c.lead_id,
        c.last_message_at,
        c.updated_at,
        c.created_at,
        l.name AS contact_name,
        l.phone AS lead_phone,
        lid_map.phone AS mapped_phone,
        COALESCE(NULLIF(lid_map.phone, ''), NULLIF(l.phone, ''), c.remote_jid) AS resolved_phone
      FROM conversations c
      LEFT JOIN leads l
        ON l.id = c.lead_id AND l.company_id = c.company_id
      LEFT JOIN whatsapp_lid_mappings lid_map
        ON lid_map.lid = COALESCE(
          NULLIF(SPLIT_PART(SPLIT_PART(c.remote_jid, '@', 1), ':', 1), ''),
          NULLIF(SPLIT_PART(SPLIT_PART(l.phone, '@', 1), ':', 1), '')
        )
      WHERE c.company_id = $1${sessionClause}${dateClause}
      ORDER BY ${activityExpr} DESC NULLS LAST
    `;

    const result = await pool.query(sql, params);
    const rawRows = Array.isArray(result?.rows) ? result.rows : [];

    const hasTimeWindow = windowInfo.startMinutes !== null || windowInfo.endMinutes !== null;
    const rows = hasTimeWindow
      ? rawRows.filter((row) => {
          const ts = row.last_message_at || row.updated_at || row.created_at;
          if (!ts) return false;
          const date = new Date(ts);
          if (!Number.isFinite(date.getTime())) return false;
          const mins = date.getHours() * 60 + date.getMinutes();
          if (windowInfo.startMinutes !== null && mins < windowInfo.startMinutes) return false;
          if (windowInfo.endMinutes !== null && mins > windowInfo.endMinutes) return false;
          return true;
        })
      : rawRows;

    let activeQueue = 0;
    let contactsCount = 0;
    let hotLeadsCount = 0;
    let closedLeadsCount = 0;
    const temperatures = { hot: 0, warm: 0, cold: 0 };
    const hourCounts = new Array(24).fill(0);

    const dddMap = new Map();
    const stateMap = new Map();
    const regionMap = new Map();
    const leadPins = [];
    const mappedLeads = [];
    const topDealCandidates = [];

    for (const row of rows) {
      const statusLower = String(row.status || 'open').toLowerCase();
      const isClosedStatus = Boolean(row.archived) || ['archived', 'closed', 'deleted', 'resolved'].includes(statusLower);
      if (!isClosedStatus) {
        activeQueue += 1;
      }

      const rawRemoteJid = String(row.remote_jid || '').trim();
      const rawRemoteLower = rawRemoteJid.toLowerCase();
      const mappedPhoneClean = String(row.mapped_phone || '').trim();
      const leadPhoneClean = String(row.lead_phone || '').trim();
      const isNonIndividualJid =
        rawRemoteLower.includes('@g.us') ||
        rawRemoteLower.includes('@broadcast') ||
        rawRemoteLower.includes('@newsletter');

      const remoteBase = rawRemoteLower.split('@')[0].split(':')[0];
      const leadBase = leadPhoneClean.toLowerCase().split('@')[0].split(':')[0];
      const hasValidMappedPhone = Boolean(mappedPhoneClean && !mappedPhoneClean.toLowerCase().includes('@lid'));
      const leadLooksLikeLid =
        leadPhoneClean.toLowerCase().includes('@lid') ||
        (rawRemoteLower.includes('@lid') && leadBase === remoteBase) ||
        /^\d{14,}$/.test(leadBase.replace(/\D/g, ''));

      let resolvedPhone = String(
        row.resolved_phone || mappedPhoneClean || leadPhoneClean || rawRemoteJid || ''
      ).trim();

      if (hasValidMappedPhone) {
        resolvedPhone = mappedPhoneClean;
      } else if (isNonIndividualJid) {
        resolvedPhone = rawRemoteJid || leadPhoneClean;
      } else if (rawRemoteLower.includes('@lid') && leadLooksLikeLid) {
        resolvedPhone = rawRemoteJid;
      } else if (rawRemoteLower.endsWith('@s.whatsapp.net') && (!leadPhoneClean || leadLooksLikeLid || leadPhoneClean.toLowerCase().includes('unknown_lead'))) {
        resolvedPhone = rawRemoteJid;
      }

      const isUnresolvedLid =
        !hasValidMappedPhone &&
        (resolvedPhone.toLowerCase().includes('@lid') ||
          (rawRemoteLower.includes('@lid') && (!leadPhoneClean || leadLooksLikeLid)));

      if (resolvedPhone || row.lead_id) {
        contactsCount += 1;
      }

      const closed = isLeadClosed(row);
      const hot = isLeadInDecision(row);
      if (closed) closedLeadsCount += 1;
      if (hot) hotLeadsCount += 1;

      const temp = classifyLeadTemperature(row);
      temperatures[temp] += 1;

      const activityTs = row.last_message_at || row.updated_at || row.created_at;
      const activityIso = activityTs ? new Date(activityTs) : null;
      const hasValidDate = activityIso && Number.isFinite(activityIso.getTime());
      if (hasValidDate) {
        const hour = activityIso.getHours();
        if (hour >= 0 && hour < 24) {
          hourCounts[hour] += 1;
        }
      }

      const displayName = String(row.contact_name || resolvedPhone || row.remote_jid || 'Lead').trim();
      if (closed || hot) {
        topDealCandidates.push({
          id: row.id,
          name: displayName,
          phone: resolvedPhone,
          funnel_stage: row.funnel_stage || 'new_lead',
          lead_temperature: row.lead_temperature || temp,
          status: row.status || 'open',
          priority: closed ? 2 : 1,
          lastMessageAt: hasValidDate ? activityIso.toISOString() : null,
        });
      }

      const ddd = (isNonIndividualJid || isUnresolvedLid) ? null : normalizePhoneDdd(resolvedPhone);
      const dddMeta = ddd ? DDD_METADATA[ddd] : null;
      const notesGeo = parseNotesGeo(row.notes);

      if (notesGeo.hasExactCoords) {
        leadPins.push({
          id: `lead-pin-${row.id}`,
          name: displayName,
          phone: resolvedPhone,
          address: notesGeo.address || (dddMeta ? `${dddMeta.stateName}, Brasil` : 'Brasil'),
          lat: notesGeo.lat,
          lng: notesGeo.lng,
          funnelStage: row.funnel_stage || 'new_lead',
          ddd: ddd || undefined,
          stateCode: dddMeta ? dddMeta.stateCode : undefined,
          stateName: dddMeta ? dddMeta.stateName : undefined,
          region: dddMeta ? dddMeta.region : undefined,
          hasExactCoords: true,
          conversationId: row.id,
        });
      }

      if (ddd && dddMeta) {
        const existingDdd = dddMap.get(ddd) || { count: 0, meta: dddMeta };
        existingDdd.count += 1;
        dddMap.set(ddd, existingDdd);

        const existingState = stateMap.get(dddMeta.stateCode) || { count: 0, meta: dddMeta, ddds: new Set() };
        existingState.count += 1;
        existingState.ddds.add(ddd);
        stateMap.set(dddMeta.stateCode, existingState);

        const existingRegion = regionMap.get(dddMeta.region) || { count: 0, states: new Set() };
        existingRegion.count += 1;
        existingRegion.states.add(dddMeta.stateCode);
        regionMap.set(dddMeta.region, existingRegion);
      }

      if ((notesGeo.hasExactCoords || (ddd && dddMeta)) && mappedLeads.length < 500) {
        mappedLeads.push({
          id: row.id,
          name: displayName,
          phone: row.lead_phone || row.remote_jid || resolvedPhone,
          mapped_phone: hasValidMappedPhone
            ? mappedPhoneClean
            : (!isNonIndividualJid && !isUnresolvedLid && resolvedPhone && !resolvedPhone.toLowerCase().includes('@lid') ? resolvedPhone : null),
          address: notesGeo.address || (dddMeta ? `${dddMeta.stateName}, Brasil` : 'Brasil'),
          ddd: ddd || null,
          stateCode: dddMeta ? dddMeta.stateCode : null,
          stateName: dddMeta ? dddMeta.stateName : null,
          region: dddMeta ? dddMeta.region : null,
          funnel_stage: row.funnel_stage || 'new_lead',
          lat: notesGeo.hasExactCoords ? notesGeo.lat : dddMeta.lat,
          lng: notesGeo.hasExactCoords ? notesGeo.lng : dddMeta.lng,
          hasExactCoords: notesGeo.hasExactCoords,
          lastMessageAt: hasValidDate ? activityIso.toISOString() : null,
        });
      }
    }

    const totalMapped = Array.from(dddMap.values()).reduce((sum, entry) => sum + entry.count, 0);

    const dddRows = Array.from(dddMap.entries())
      .map(([ddd, entry], index) => ({
        id: `ddd-${ddd}`,
        label: `DDD ${ddd}`,
        meta: `${entry.meta.stateCode} • ${entry.meta.region}`,
        count: entry.count,
        share: totalMapped > 0 ? Math.round((entry.count / totalMapped) * 100) : 0,
        lat: entry.meta.lat + ((index % 3) - 1) * 0.35,
        lng: entry.meta.lng + ((index % 4) - 1.5) * 0.35,
      }))
      .sort((a, b) => b.count - a.count);

    const stateRows = Array.from(stateMap.entries())
      .map(([stateCode, entry]) => ({
        id: `state-${stateCode}`,
        label: entry.meta.stateName,
        meta: `${stateCode} • ${entry.meta.region} • ${entry.ddds.size} ${entry.ddds.size === 1 ? 'DDD' : 'DDDs'}`,
        count: entry.count,
        share: totalMapped > 0 ? Math.round((entry.count / totalMapped) * 100) : 0,
        lat: entry.meta.lat,
        lng: entry.meta.lng,
      }))
      .sort((a, b) => b.count - a.count);

    const regionRows = Array.from(regionMap.entries())
      .map(([region, entry]) => ({
        id: `region-${region}`,
        label: region,
        meta: `${entry.states.size} ${entry.states.size === 1 ? 'estado ativo' : 'estados ativos'}`,
        count: entry.count,
        share: totalMapped > 0 ? Math.round((entry.count / totalMapped) * 100) : 0,
        lat: REGION_COORDINATES[region]?.lat,
        lng: REGION_COORDINATES[region]?.lng,
      }))
      .sort((a, b) => b.count - a.count);

    const points = stateRows.map((row) => ({
      id: row.id,
      label: row.label,
      count: row.count,
      lat: row.lat ?? -14.2,
      lng: row.lng ?? -51.9,
    }));

    const hourlyData = [
      { block: '00h-06h', label: 'Madrugada (00-06)', volume: hourCounts.slice(0, 6).reduce((a, b) => a + b, 0) },
      { block: '06h-12h', label: 'Manhã (06-12)', volume: hourCounts.slice(6, 12).reduce((a, b) => a + b, 0) },
      { block: '12h-18h', label: 'Tarde (12-18)', volume: hourCounts.slice(12, 18).reduce((a, b) => a + b, 0) },
      { block: '18h-24h', label: 'Noite (18-24)', volume: hourCounts.slice(18, 24).reduce((a, b) => a + b, 0) },
    ];

    const topDeals = topDealCandidates
      .sort((a, b) => b.priority - a.priority || String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')))
      .slice(0, 10)
      .map(({ priority, ...deal }) => deal);

    return res.status(200).json({
      sessionId: sessionId || 'all',
      dateRange: windowInfo.dateRange,
      summary: {
        totalConversations: rows.length,
        activeQueue,
        contactsCount,
        hotLeadsCount,
        closedLeadsCount,
        temperatures,
        hourlyData,
        topDeals,
      },
      map: {
        totalMapped,
        activeStates: stateRows.length,
        identifiedDdds: dddRows.length,
        topRegionLabel: regionRows[0] ? `${regionRows[0].label} (${regionRows[0].share}%)` : '—',
        regionRows,
        stateRows,
        dddRows,
        points,
        leadPins,
        mappedLeads,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load dashboard summary.' });
  }
}

module.exports = {
  getDashboard,
  getDashboardSummary,
  getMetrics,
  getSummary,
};
