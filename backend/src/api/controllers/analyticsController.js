const analyticsService = require('../../../services/analyticsService');
const metricsTracker = require('../../../services/metricsTracker');
const { getCompanyId } = require('../../../services/tenantContext');
const {
  computeCanonicalBaseStats,
  isArchivedRow,
} = require('../../../services/canonicalContactMetrics');
const {
  DDD_METADATA,
  REGION_COORDINATES,
  normalizePhoneDdd,
  parseNotesGeo,
  isLeadClosed,
  isLeadInDecision,
  classifyLeadTemperature,
} = require('../../../services/geo/brazilDddMetadata');
const {
  backfillAllConversationsGeo,
} = require('../../../services/geo/customerGeoResolver');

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
    const periodPredicates = [];
    if (windowInfo.start) {
      params.push(windowInfo.start.toISOString());
      periodPredicates.push(`${activityExpr} >= $${params.length}::timestamptz`);
    }
    if (windowInfo.end) {
      params.push(windowInfo.end.toISOString());
      periodPredicates.push(`${activityExpr} <= $${params.length}::timestamptz`);
    }
    const inPeriodExpr = periodPredicates.length > 0 ? periodPredicates.join(' AND ') : 'true';

    const buildSummarySql = (includeGeoCols = true) => `
      SELECT
        c.id,
        c.company_id,
        c.remote_jid,
        c.status,
        COALESCE(c.archived, false) AS archived,
        c.unread_count,
        c.ai_enabled,
        c.lead_temperature,
        c.funnel_stage,
        c.tags,
        c.notes,
        c.session_id,
        c.lead_id,
        c.last_message_at,
        c.updated_at,
        c.created_at,
        ${includeGeoCols ? `
        c.geo_lat,
        c.geo_lng,
        c.geo_precision,
        c.geo_city,
        c.geo_state,
        c.geo_cep,
        c.geo_neighborhood,
        c.geo_street,
        c.geo_source,` : ''}
        (${inPeriodExpr}) AS in_period,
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
      WHERE c.company_id = $1${sessionClause}
      ORDER BY ${activityExpr} DESC NULLS LAST
    `;

    let result;
    try {
      result = await pool.query(buildSummarySql(true), params);
    } catch (sqlErr) {
      if (sqlErr?.code === '42703') {
        result = await pool.query(buildSummarySql(false), params);
      } else {
        throw sqlErr;
      }
    }

    const rawRows = Array.isArray(result?.rows) ? result.rows : [];
    const baseStats = computeCanonicalBaseStats(rawRows, { sessionId });

    const periodCandidateRows = rawRows.filter((row) => row.in_period !== false);
    const hasTimeWindow = windowInfo.startMinutes !== null || windowInfo.endMinutes !== null;
    const rows = hasTimeWindow
      ? periodCandidateRows.filter((row) => {
          const ts = row.last_message_at || row.updated_at || row.created_at;
          if (!ts) return false;
          const date = new Date(ts);
          if (!Number.isFinite(date.getTime())) return false;
          const mins = date.getHours() * 60 + date.getMinutes();
          if (windowInfo.startMinutes !== null && mins < windowInfo.startMinutes) return false;
          if (windowInfo.endMinutes !== null && mins > windowInfo.endMinutes) return false;
          return true;
        })
      : periodCandidateRows;

    let activeQueue = 0;
    let contactsCount = 0;
    let hotLeadsCount = 0;
    let closedLeadsCount = 0;
    const temperatures = { hot: 0, warm: 0, cold: 0 };
    const hourCounts = new Array(24).fill(0);

    const dddMap = new Map();
    const stateMap = new Map();
    const regionMap = new Map();
    const cityMap = new Map();
    const leadPins = [];
    const mappedLeads = [];
    const topDealCandidates = [];
    let preciseMappedCount = 0;

    for (const row of rows) {
      const statusLower = String(row.status || 'open').toLowerCase();
      const isClosedStatus = isArchivedRow(row) || ['archived', 'closed', 'deleted', 'resolved'].includes(statusLower);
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
    }

    // Customer Map aggregates across the full canonical session base (DDD baseline + progressive City/CEP/Street precision)
    const mapSourceRows = baseStats.canonicalRows.length > 0 ? baseStats.canonicalRows : rows;
    for (const row of mapSourceRows) {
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

      const displayName = String(row.contact_name || resolvedPhone || row.remote_jid || 'Lead').trim();
      const activityTs = row.last_message_at || row.updated_at || row.created_at;
      const activityIso = activityTs ? new Date(activityTs) : null;
      const hasValidDate = activityIso && Number.isFinite(activityIso.getTime());

      const ddd = (isNonIndividualJid || isUnresolvedLid) ? null : normalizePhoneDdd(resolvedPhone);
      const dddMeta = ddd ? DDD_METADATA[ddd] : null;
      const notesGeo = parseNotesGeo(row.notes);

      const storedLat = row.geo_lat != null ? Number(row.geo_lat) : null;
      const storedLng = row.geo_lng != null ? Number(row.geo_lng) : null;
      const storedPrecision = row.geo_precision ? String(row.geo_precision).trim().toLowerCase() : null;
      const hasStoredCoords = Number.isFinite(storedLat) && Number.isFinite(storedLng) && storedPrecision && storedPrecision !== 'none';
      const isStoredPrecise = Boolean(hasStoredCoords && ['gps', 'street', 'cep', 'neighborhood', 'city', 'ip'].includes(storedPrecision));

      const effectiveLat = notesGeo.hasExactCoords
        ? notesGeo.lat
        : hasStoredCoords
          ? storedLat
          : (dddMeta?.lat ?? null);
      const effectiveLng = notesGeo.hasExactCoords
        ? notesGeo.lng
        : hasStoredCoords
          ? storedLng
          : (dddMeta?.lng ?? null);
      const effectivePrecision = notesGeo.hasExactCoords
        ? 'street'
        : isStoredPrecise
          ? storedPrecision
          : (dddMeta ? 'ddd' : 'none');

      const resolvedStateCode = row.geo_state || (dddMeta ? dddMeta.stateCode : null);
      const stateDddFallback = resolvedStateCode
        ? Object.values(DDD_METADATA).find((entry) => entry.stateCode === resolvedStateCode)
        : null;
      const resolvedStateName = dddMeta?.stateName || stateDddFallback?.stateName || resolvedStateCode || null;
      const resolvedRegion = dddMeta?.region || stateDddFallback?.region || null;
      const resolvedCity = row.geo_city || (isStoredPrecise ? null : (dddMeta?.cityName || null));
      const resolvedCep = row.geo_cep || null;
      const resolvedStreet = row.geo_street || notesGeo.address || null;
      const resolvedNeighborhood = row.geo_neighborhood || null;

      const addressParts = [];
      if (resolvedStreet) addressParts.push(resolvedStreet);
      if (resolvedNeighborhood) addressParts.push(resolvedNeighborhood);
      if (resolvedCity && resolvedStateCode) addressParts.push(`${resolvedCity} - ${resolvedStateCode}`);
      else if (resolvedStateName) addressParts.push(ddd ? `${resolvedStateName} (DDD ${ddd})` : resolvedStateName);
      if (resolvedCep) addressParts.push(`CEP ${resolvedCep}`);
      const effectiveAddress = addressParts.filter(Boolean).join(', ') || 'Brasil';

      const emitPin = Boolean(notesGeo.hasExactCoords || hasStoredCoords || (ddd && dddMeta));
      if (emitPin && effectiveLat !== null && effectiveLng !== null) {
        leadPins.push({
          id: `lead-pin-${row.id}`,
          name: displayName,
          phone: resolvedPhone,
          address: effectiveAddress,
          lat: effectiveLat,
          lng: effectiveLng,
          funnelStage: row.funnel_stage || 'new_lead',
          ddd: ddd || undefined,
          stateCode: resolvedStateCode || undefined,
          stateName: resolvedStateName || undefined,
          region: resolvedRegion || undefined,
          city: resolvedCity || undefined,
          cep: resolvedCep || undefined,
          neighborhood: resolvedNeighborhood || undefined,
          street: resolvedStreet || undefined,
          precision: effectivePrecision,
          hasExactCoords: Boolean(notesGeo.hasExactCoords || storedPrecision === 'gps' || storedPrecision === 'street' || storedPrecision === 'cep'),
          conversationId: row.id,
        });
      }

      if (notesGeo.hasExactCoords || isStoredPrecise) {
        preciseMappedCount += 1;
      }

      if (ddd && dddMeta) {
        const existingDdd = dddMap.get(ddd) || { count: 0, meta: dddMeta };
        existingDdd.count += 1;
        dddMap.set(ddd, existingDdd);
      }

      if (resolvedStateCode) {
        const fallbackMeta = dddMeta || stateDddFallback || {
          stateCode: resolvedStateCode,
          stateName: resolvedStateName || resolvedStateCode,
          region: resolvedRegion || 'Outros',
          lat: effectiveLat ?? -14.2,
          lng: effectiveLng ?? -51.9,
        };
        const existingState = stateMap.get(resolvedStateCode) || { count: 0, meta: fallbackMeta, ddds: new Set() };
        existingState.count += 1;
        if (ddd) existingState.ddds.add(ddd);
        stateMap.set(resolvedStateCode, existingState);
      }

      if (resolvedRegion) {
        const existingRegion = regionMap.get(resolvedRegion) || { count: 0, states: new Set() };
        existingRegion.count += 1;
        if (resolvedStateCode) existingRegion.states.add(resolvedStateCode);
        regionMap.set(resolvedRegion, existingRegion);
      }

      if (resolvedCity && resolvedStateCode && effectiveLat !== null && effectiveLng !== null) {
        const cityKey = `${resolvedCity.toLowerCase()}::${resolvedStateCode}`;
        const existingCity = cityMap.get(cityKey) || {
          city: resolvedCity,
          stateCode: resolvedStateCode,
          region: resolvedRegion || '',
          count: 0,
          preciseCount: 0,
          latSum: 0,
          lngSum: 0,
        };
        existingCity.count += 1;
        if (isStoredPrecise || notesGeo.hasExactCoords) existingCity.preciseCount += 1;
        existingCity.latSum += effectiveLat;
        existingCity.lngSum += effectiveLng;
        cityMap.set(cityKey, existingCity);
      }

      if (notesGeo.hasExactCoords || hasStoredCoords || (ddd && dddMeta)) {
        mappedLeads.push({
          id: row.id,
          name: displayName,
          phone: row.lead_phone || row.remote_jid || resolvedPhone,
          mapped_phone: hasValidMappedPhone
            ? mappedPhoneClean
            : (!isNonIndividualJid && !isUnresolvedLid && resolvedPhone && !resolvedPhone.toLowerCase().includes('@lid') ? resolvedPhone : null),
          address: effectiveAddress,
          ddd: ddd || null,
          stateCode: resolvedStateCode || null,
          stateName: resolvedStateName || null,
          region: resolvedRegion || null,
          city: resolvedCity || null,
          cep: resolvedCep || null,
          neighborhood: resolvedNeighborhood || null,
          street: resolvedStreet || null,
          precision: effectivePrecision,
          funnel_stage: row.funnel_stage || 'new_lead',
          lat: effectiveLat,
          lng: effectiveLng,
          hasExactCoords: Boolean(notesGeo.hasExactCoords || isStoredPrecise),
          lastMessageAt: hasValidDate ? activityIso.toISOString() : null,
        });
      }
    }

    const totalMapped = mappedLeads.length;

    const dddRows = Array.from(dddMap.entries())
      .map(([ddd, entry], index) => ({
        id: `ddd-${ddd}`,
        label: `DDD ${ddd}`,
        meta: `${entry.meta.cityName ? `${entry.meta.cityName} • ` : ''}${entry.meta.stateCode} • ${entry.meta.region}`,
        count: entry.count,
        share: totalMapped > 0 ? Math.round((entry.count / totalMapped) * 100) : 0,
        lat: entry.meta.lat + ((index % 3) - 1) * 0.35,
        lng: entry.meta.lng + ((index % 4) - 1.5) * 0.35,
      }))
      .sort((a, b) => b.count - a.count);

    const cityRows = Array.from(cityMap.entries())
      .map(([key, entry]) => ({
        id: `city-${key.replace(/[^a-z0-9]+/g, '-')}`,
        label: `${entry.city} - ${entry.stateCode}`,
        meta: entry.preciseCount > 0
          ? `${entry.preciseCount} via CEP/Rua${entry.region ? ` • ${entry.region}` : ''}`
          : `Base DDD${entry.region ? ` • ${entry.region}` : ''}`,
        count: entry.count,
        share: totalMapped > 0 ? Math.round((entry.count / totalMapped) * 100) : 0,
        lat: Number((entry.latSum / Math.max(entry.count, 1)).toFixed(6)),
        lng: Number((entry.lngSum / Math.max(entry.count, 1)).toFixed(6)),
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

    const points = (cityRows.length > 0 ? cityRows : stateRows).map((row) => ({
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
        inboxActiveTotal: baseStats.inboxActiveTotal,
        baseArchivedTotal: baseStats.baseArchivedTotal,
        baseTotalContacts: baseStats.baseTotalContacts,
        baseIndividualContacts: baseStats.baseIndividualContacts,
        baseGroupsCount: baseStats.baseGroupsCount,
        contactsCount,
        hotLeadsCount,
        closedLeadsCount,
        temperatures,
        baseTemperatures: baseStats.baseTemperatures,
        hourlyData,
        topDeals,
      },
      map: {
        totalMapped,
        preciseMappedCount,
        activeStates: stateRows.length,
        identifiedDdds: dddRows.length,
        identifiedCities: cityRows.length,
        topRegionLabel: regionRows[0] ? `${regionRows[0].label} (${regionRows[0].share}%)` : '—',
        regionRows,
        stateRows,
        dddRows,
        cityRows,
        points,
        leadPins,
        mappedLeads,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load dashboard summary.' });
  }
}

async function recalculateGeo(req, res) {
  try {
    const companyId = getCompanyId(req);
    const sessionId = normalizeSessionParam(req.body?.sessionId || req.query?.sessionId);
    const report = await backfillAllConversationsGeo({
      companyId,
      sessionId,
      allowNetwork: req.body?.allowNetwork !== false,
    });
    return res.status(200).json(report);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to recalculate customer geolocation.' });
  }
}

module.exports = {
  getDashboard,
  getDashboardSummary,
  getMetrics,
  getSummary,
  recalculateGeo,
};
