'use strict';

const { classifyLeadTemperature } = require('./geo/brazilDddMetadata');

function extractRawBase(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .split('@')[0]
    .split(':')[0];
}

function extractDigits(value) {
  return extractRawBase(value).replace(/\D/g, '');
}

function normalizePhoneDigits(value) {
  const digits = extractDigits(value);
  if (!digits) return '';
  if (!digits.startsWith('0') && !digits.startsWith('55') && (digits.length === 10 || digits.length === 11)) {
    return `55${digits}`;
  }
  return digits;
}

function normalizeSessionScope(sessionId) {
  const value = String(sessionId || '').trim().toLowerCase();
  if (!value || value === 'default' || value === 'main') return 'main';
  return value;
}

function isGroupRow(row) {
  const remote = String(row?.remote_jid || row?.remoteJid || '').trim().toLowerCase();
  const phone = String(row?.phone || row?.lead_phone || row?.leadPhone || '').trim().toLowerCase();
  return row?.isGroup === true || row?.is_group === true || remote.includes('@g.us') || phone.includes('@g.us');
}

function isSystemBroadcastRow(row) {
  const remote = String(row?.remote_jid || row?.remoteJid || '').trim().toLowerCase();
  return (
    remote === 'status@broadcast' ||
    remote.endsWith('@newsletter') ||
    remote.endsWith('@broadcast')
  );
}

function isArchivedRow(row) {
  return Boolean(row?.archived === true) || String(row?.status || '').trim().toLowerCase() === 'archived';
}

function getOwnSessionPhones(sessionId) {
  const ownSet = new Set();
  try {
    const sessionManager = require('./sessionManager');
    const candidates = [];
    if (sessionId && typeof sessionManager.getSession === 'function') {
      const target = sessionManager.getSession(sessionId);
      if (target) candidates.push(target);
      if (normalizeSessionScope(sessionId) === 'main') {
        const mainAlias = sessionManager.getSession('main') || sessionManager.getSession('default');
        if (mainAlias) candidates.push(mainAlias);
      }
    } else if (typeof sessionManager.listSessions === 'function') {
      const list = sessionManager.listSessions();
      if (Array.isArray(list)) candidates.push(...list);
    }

    for (const s of candidates) {
      if (!s) continue;
      for (const raw of [s.phone, s.user?.id, s.sock?.user?.id, s.me?.id]) {
        const norm = normalizePhoneDigits(raw);
        if (norm && norm.length >= 8 && norm.length <= 15) {
          ownSet.add(norm);
        }
      }
    }
  } catch (_) {
    // sessionManager unavailable during isolated unit tests
  }
  return ownSet;
}

function isOwnSessionRow(row, ownPhoneSet) {
  if (!ownPhoneSet || ownPhoneSet.size === 0 || isGroupRow(row)) return false;
  const candidates = [
    row?.mapped_phone,
    row?.mappedPhone,
    row?.resolved_phone,
    row?.resolvedPhone,
    row?.lead_phone,
    row?.leadPhone,
    row?.phone,
    row?.remote_jid,
    row?.remoteJid,
  ];
  for (const cand of candidates) {
    const str = String(cand || '').trim().toLowerCase();
    if (!str || str.includes('@lid') || str.includes('@g.us')) continue;
    const norm = normalizePhoneDigits(str);
    if (norm && ownPhoneSet.has(norm)) return true;
  }
  return false;
}

function getCanonicalContactKey(row) {
  const rawRemote = String(row?.remote_jid || row?.remoteJid || '').trim();
  const rawRemoteLower = rawRemote.toLowerCase();
  const mappedPhone = String(row?.mapped_phone || row?.mappedPhone || '').trim();
  const resolvedPhone = String(row?.resolved_phone || row?.resolvedPhone || '').trim();
  const leadPhone = String(row?.lead_phone || row?.leadPhone || row?.phone || '').trim();

  if (rawRemoteLower.includes('@g.us') || leadPhone.toLowerCase().includes('@g.us')) {
    const groupBase = extractRawBase(rawRemoteLower.includes('@g.us') ? rawRemote : leadPhone);
    return `grp:${groupBase || row?.id || 'unknown'}`;
  }

  const mappedIsValid = Boolean(
    mappedPhone &&
    !mappedPhone.toLowerCase().includes('@lid') &&
    !mappedPhone.toLowerCase().includes('@g.us')
  );
  if (mappedIsValid) {
    const digits = normalizePhoneDigits(mappedPhone);
    if (digits.length >= 6 && digits.length <= 15) return `ph:${digits}`;
  }

  const resolvedIsLid = resolvedPhone.toLowerCase().includes('@lid') || /^\d{14,}$/.test(extractDigits(resolvedPhone));
  if (resolvedPhone && !resolvedIsLid && !resolvedPhone.toLowerCase().includes('unknown_lead')) {
    const digits = normalizePhoneDigits(resolvedPhone);
    if (digits.length >= 6 && digits.length <= 13) return `ph:${digits}`;
  }

  const leadIsLid = leadPhone.toLowerCase().includes('@lid') || /^\d{14,}$/.test(extractDigits(leadPhone));
  if (leadPhone && !leadIsLid && !leadPhone.toLowerCase().includes('unknown_lead')) {
    const digits = normalizePhoneDigits(leadPhone);
    if (digits.length >= 6 && digits.length <= 13) return `ph:${digits}`;
  }

  if (rawRemoteLower.includes('@s.whatsapp.net')) {
    const digits = normalizePhoneDigits(rawRemote);
    if (digits.length >= 6 && digits.length <= 13) return `ph:${digits}`;
  }

  if (rawRemoteLower.includes('@lid') || /^\d{14,}$/.test(extractDigits(rawRemote))) {
    const lidDigits = extractDigits(rawRemote) || extractRawBase(rawRemote);
    if (lidDigits) return `lid:${lidDigits}`;
  }

  const fallbackDigits = normalizePhoneDigits(leadPhone || rawRemote);
  if (fallbackDigits) return `ph:${fallbackDigits}`;

  return `id:${row?.id ?? (rawRemote || leadPhone || 'unknown')}`;
}

function getRowTimestampMs(row) {
  const ts = row?.last_message_at || row?.lastMessageAt || row?.updated_at || row?.updatedAt || row?.created_at || row?.createdAt;
  if (!ts) return 0;
  const ms = new Date(ts).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function deduplicateCanonicalConversations(rows = [], options = {}) {
  const ownPhones = options.ownPhones instanceof Set
    ? options.ownPhones
    : options.excludeOwnPhone === false
      ? new Set()
      : getOwnSessionPhones(options.sessionId);

  const grouped = new Map();

  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || isSystemBroadcastRow(row) || isOwnSessionRow(row, ownPhones)) {
      continue;
    }

    const companyScope = String(row.company_id || 'default').trim() || 'default';
    const sessionScope = options.ignoreSessionInKey ? 'any' : normalizeSessionScope(row.session_id || row.sessionId);
    const contactKey = getCanonicalContactKey(row);
    const mapKey = `${companyScope}::${sessionScope}::${contactKey}`;

    const existing = grouped.get(mapKey);
    if (!existing) {
      grouped.set(mapKey, { ...row });
      continue;
    }

    const rowTs = getRowTimestampMs(row);
    const existingTs = getRowTimestampMs(existing);
    const rowId = Number(row.id) || 0;
    const existingId = Number(existing.id) || 0;
    const replacePrimary = rowTs > existingTs || (rowTs === existingTs && rowId > existingId);

    const primary = replacePrimary ? { ...row } : existing;
    const secondary = replacePrimary ? existing : row;

    if (!primary.mapped_phone && secondary.mapped_phone) primary.mapped_phone = secondary.mapped_phone;
    if (!primary.contact_name && secondary.contact_name) primary.contact_name = secondary.contact_name;
    if (!primary.notes && secondary.notes) primary.notes = secondary.notes;
    if (primary.geo_lat == null && secondary.geo_lat != null) {
      primary.geo_lat = secondary.geo_lat;
      primary.geo_lng = secondary.geo_lng;
      primary.geo_precision = secondary.geo_precision;
      primary.geo_city = secondary.geo_city;
      primary.geo_state = secondary.geo_state;
      primary.geo_cep = secondary.geo_cep;
      primary.geo_street = secondary.geo_street;
      primary.geo_source = secondary.geo_source;
    }
    primary.unread_count = Math.max(Number(primary.unread_count || 0), Number(secondary.unread_count || 0));
    primary.ai_enabled = Boolean(primary.ai_enabled || secondary.ai_enabled);
    if (primary.in_period === false && secondary.in_period === true) {
      primary.in_period = true;
    }

    grouped.set(mapKey, primary);
  }

  return Array.from(grouped.values()).sort((a, b) => {
    const diff = getRowTimestampMs(b) - getRowTimestampMs(a);
    if (diff !== 0) return diff;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });
}

function computeCanonicalBaseStats(rows = [], options = {}) {
  const canonicalRows = deduplicateCanonicalConversations(rows, options);
  let inboxActiveTotal = 0;
  let baseArchivedTotal = 0;
  let unreadTotal = 0;
  let aiActiveTotal = 0;
  let baseIndividualContacts = 0;
  let baseGroupsCount = 0;
  const baseTemperatures = { hot: 0, warm: 0, cold: 0 };

  for (const row of canonicalRows) {
    const archived = isArchivedRow(row);
    if (archived) {
      baseArchivedTotal += 1;
    } else {
      inboxActiveTotal += 1;
      if (Number(row.unread_count || 0) > 0) unreadTotal += 1;
      if (Boolean(row.ai_enabled)) aiActiveTotal += 1;
    }

    if (isGroupRow(row)) {
      baseGroupsCount += 1;
    } else {
      baseIndividualContacts += 1;
    }

    const temp = classifyLeadTemperature(row);
    if (temp === 'hot') baseTemperatures.hot += 1;
    else if (temp === 'warm') baseTemperatures.warm += 1;
    else baseTemperatures.cold += 1;
  }

  return {
    canonicalRows,
    baseTotalContacts: canonicalRows.length,
    inboxActiveTotal,
    baseArchivedTotal,
    unreadTotal,
    aiActiveTotal,
    baseIndividualContacts,
    baseGroupsCount,
    baseTemperatures,
  };
}

async function queryCanonicalConversationCounts(queryFn, { companyId = 'default', sessionId = null } = {}) {
  const cleanCompanyId = String(companyId || 'default').trim() || 'default';
  const cleanSessionId = sessionId && String(sessionId).trim().toLowerCase() !== 'all'
    ? String(sessionId).trim()
    : null;

  const params = [cleanCompanyId];
  let sessionFilter = '';
  if (cleanSessionId) {
    params.push(cleanSessionId);
    if (normalizeSessionScope(cleanSessionId) === 'main') {
      sessionFilter = ` AND (conv.session_id = $${params.length} OR conv.session_id IS NULL OR conv.session_id = '')`;
    } else {
      sessionFilter = ` AND conv.session_id = $${params.length}`;
    }
  }

  const companyClause = cleanCompanyId === 'default'
    ? `(conv.company_id = $1 OR conv.company_id IS NULL)`
    : `conv.company_id = $1`;

  const result = await queryFn(
    `
      SELECT
        conv.id,
        conv.company_id,
        conv.lead_id,
        conv.session_id,
        conv.remote_jid,
        conv.status,
        COALESCE(conv.archived, false) AS archived,
        conv.unread_count,
        conv.ai_enabled,
        conv.lead_temperature,
        conv.funnel_stage,
        conv.tags,
        conv.last_message_at,
        conv.updated_at,
        conv.created_at,
        l.phone AS lead_phone,
        lid_map.phone AS mapped_phone,
        COALESCE(NULLIF(lid_map.phone, ''), NULLIF(l.phone, ''), conv.remote_jid) AS resolved_phone
      FROM conversations conv
      LEFT JOIN leads l
        ON l.id = conv.lead_id AND (l.company_id = conv.company_id OR (conv.company_id IS NULL AND l.company_id = 'default'))
      LEFT JOIN whatsapp_lid_mappings lid_map
        ON lid_map.lid = regexp_replace(COALESCE(conv.remote_jid, l.phone, ''), '@.*$', '')
      WHERE ${companyClause}${sessionFilter}
    `,
    params
  );

  const stats = computeCanonicalBaseStats(result?.rows || [], { sessionId: cleanSessionId });

  return {
    total: stats.baseTotalContacts,
    active: stats.inboxActiveTotal,
    archived: stats.baseArchivedTotal,
    unread: stats.unreadTotal,
    ai_active: stats.aiActiveTotal,
    baseTotalContacts: stats.baseTotalContacts,
    baseIndividualContacts: stats.baseIndividualContacts,
    baseGroupsCount: stats.baseGroupsCount,
    baseTemperatures: stats.baseTemperatures,
  };
}

module.exports = {
  normalizePhoneDigits,
  normalizeSessionScope,
  isGroupRow,
  isSystemBroadcastRow,
  isArchivedRow,
  getOwnSessionPhones,
  isOwnSessionRow,
  getCanonicalContactKey,
  deduplicateCanonicalConversations,
  computeCanonicalBaseStats,
  queryCanonicalConversationCounts,
};
