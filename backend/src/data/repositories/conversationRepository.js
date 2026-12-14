const { query } = require('../../infrastructure/config/database');
const contactRepository = require('./contactRepository');

// Bugfix#2: bounded TTL cache. Prior implementation used an unbounded Map
// with no expiry and returned the same array reference to every caller,
// which caused stale reads, memory growth per unique session_id, and
// downstream mutation bugs.
const CONVERSATION_CACHE_TTL_MS = Math.max(
  1_000,
  Number(process.env.CONVERSATION_CACHE_TTL_MS) || 15_000
);
const CONVERSATION_CACHE_MAX_ENTRIES = Math.max(
  32,
  Number(process.env.CONVERSATION_CACHE_MAX_ENTRIES) || 512
);
const RECENT_CONVERSATION_DAYS = Math.max(1, Number(process.env.RECENT_CONTACT_WINDOW_DAYS || 30));
const conversationCache = new Map();

function buildRecentConversationCondition(daysParamPlaceholder, alias = 'conv') {
  return `(
    COALESCE(${alias}.is_pinned, false) = true
    OR COALESCE(${alias}.unread_count, 0) > 0
    OR (
      COALESCE(${alias}.last_message_at, timezone('UTC', ${alias}.updated_at), timezone('UTC', ${alias}.created_at)) >= NOW() - (${daysParamPlaceholder} * INTERVAL '1 day')
      AND (
        NULLIF(BTRIM(${alias}.last_message), '') IS NOT NULL
        OR EXISTS (SELECT 1 FROM messages msg WHERE msg.conversation_id = ${alias}.id)
        OR ${alias}.context_token IS NOT NULL
        OR ${alias}.created_at >= NOW() - INTERVAL '1 hour'
      )
    )
  )`;
}

function getCompanyId(companyId) {
  return companyId || process.env.DEFAULT_COMPANY_ID || 'default';
}

function getCacheKey(companyId, limit = 50, sessionId = null) {
  return `${getCompanyId(companyId)}:${limit}:${sessionId || '*'}`;
}

function readCache(cacheKey) {
  const entry = conversationCache.get(cacheKey);

  if (!entry) {
    return null;
  }

  if (entry.expiresAt <= Date.now()) {
    conversationCache.delete(cacheKey);
    return null;
  }

  // Touch for simple LRU: move key to end of insertion order.
  conversationCache.delete(cacheKey);
  conversationCache.set(cacheKey, entry);

  // Return a shallow copy so callers cannot mutate the cached array.
  return entry.value.slice();
}

function writeCache(cacheKey, value) {
  conversationCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + CONVERSATION_CACHE_TTL_MS,
  });

  if (conversationCache.size > CONVERSATION_CACHE_MAX_ENTRIES) {
    // Evict the oldest key (insertion order).
    const oldestKey = conversationCache.keys().next().value;
    if (oldestKey !== undefined) {
      conversationCache.delete(oldestKey);
    }
  }
}

function invalidateConversationCache(companyId) {
  const normalizedCompanyId = getCompanyId(companyId);

  for (const key of conversationCache.keys()) {
    if (key.startsWith(`${normalizedCompanyId}:`)) {
      conversationCache.delete(key);
    }
  }
}

function mapConversation(row) {
  if (!row) {
    return null;
  }

  const isGroup =
    Boolean(row.is_group) ||
    String(row.remote_jid || '').toLowerCase().endsWith('@g.us') ||
    String(row.phone || '').toLowerCase().endsWith('@g.us');

  let resolvedPhone = isGroup
    ? (String(row.remote_jid || row.phone || '').endsWith('@g.us')
        ? String(row.remote_jid || row.phone)
        : `${String(row.remote_jid || row.phone || '').replace(/@.*$/, '')}@g.us`)
    : (row.mapped_phone || row.phone);
  let rawLid = null;
  const candidatePhone = String(row.phone || row.remote_jid || '');
  if (candidatePhone && !isGroup) {
    const cleanPhone = candidatePhone.replace(/@.*$/, '').replace(/\D/g, '');
    if (candidatePhone.includes('@lid') || (cleanPhone.length >= 14 && cleanPhone.length <= 16 && !cleanPhone.startsWith('55'))) {
      rawLid = cleanPhone;
      if (row.mapped_phone) {
        resolvedPhone = row.mapped_phone;
      } else if (global.lidToPhoneMap && global.lidToPhoneMap.has(cleanPhone)) {
        resolvedPhone = global.lidToPhoneMap.get(cleanPhone);
      }
    }
  }

  let displayName = row.name || (isGroup ? 'Grupo WhatsApp' : 'Contato');
  const rawName = String(displayName).trim();
  const nameWithoutDomain = rawName.replace(/@.*$/, '');
  const nameDigits = nameWithoutDomain.replace(/\D/g, '');
  const isRawLidName =
    !isGroup &&
    (rawName.includes('@lid') ||
      (/^\d{14,16}$/.test(nameWithoutDomain) && !nameWithoutDomain.startsWith('55')));

  if (isGroup && (rawName.endsWith('@g.us') || /^\d{10,22}(-\d+)?$/.test(nameWithoutDomain))) {
    const shortGroup = (nameDigits || String(row.id || '0000')).slice(-4);
    displayName = `Grupo WhatsApp #${shortGroup}`;
  } else if (isRawLidName) {
    const cleanResolved = String(resolvedPhone || '').replace(/@.*$/, '').replace(/\D/g, '');
    if (cleanResolved && (cleanResolved.length <= 13 || cleanResolved.startsWith('55')) && cleanResolved !== rawLid) {
      displayName = cleanResolved;
    } else {
      const shortId = (rawLid || nameDigits || String(row.id || '0000')).slice(-4);
      displayName = `Cliente WhatsApp #${shortId}`;
    }
  } else if (rawName.includes('@s.whatsapp.net') || rawName.includes('@c.us')) {
    displayName = nameWithoutDomain;
  }

  return {
    agent_name: row.agent_name || null,
    aiEnabled: row.ai_enabled !== false,
    company_id: row.company_id,
    contact_id: row.lead_id,
    createdAt: row.created_at,
    funnel_stage: row.funnel_stage || 'new_lead',
    id: row.id,
    chatId: row.remote_jid,
    isGroup,
    lastMessage: row.last_message || '',
    lastMessageType: row.last_message_type || 'text',
    lead_id: row.lead_id,
    remote_jid: row.remote_jid,
    remoteJid: row.remote_jid,
    lead_confidence: Number(row.lead_confidence) || 0,
    lead_intent: row.lead_intent || 'information',
    lead_temperature: row.lead_temperature || 'cold',
    name: displayName,
    next_action: row.next_action || 'educate',
    notes: row.notes || '',
    phone: resolvedPhone,
    lid: rawLid,
    session_id: row.session_id,
    status: row.status || 'open',
    summary: row.summary || 'Conversa iniciada sem resumo disponível.',
    tags: Array.isArray(row.tags) ? row.tags : [],
    whatsappLabels: Array.isArray(row.whatsapp_labels) ? row.whatsapp_labels : [],
    pinnedQuickReplies: Array.isArray(row.pinned_quick_replies) ? row.pinned_quick_replies : [],
    unreadCount: Number(row.unread_count) || 0,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at || row.updated_at || row.created_at,
    isBlocked: !!row.is_blocked,
    is_pinned: Boolean(row.is_pinned),
    pinned: Boolean(row.is_pinned),
    pinned_at: row.pinned_at || null,
    archived: Boolean(row.archived || row.status === "archived"),
    archived_at: row.archived_at || null,
    hasContextToken: Boolean(row.has_context_token || row.context_token),
    contextTokenMeta: row.context_token_meta || null,
  };
}

function getBaseSelect() {
  return `
    SELECT
      conv.id,
      conv.company_id,
      conv.lead_id,
      conv.remote_jid,
      conv.session_id,
      conv.status,
      conv.lead_temperature,
      conv.funnel_stage,
      conv.agent_name,
      conv.tags,
      COALESCE(conv.whatsapp_labels, '{}') AS whatsapp_labels,
      COALESCE(conv.pinned_quick_replies, '{}') AS pinned_quick_replies,
      conv.summary,
      conv.last_message,
      conv.last_message_type,
      conv.ai_enabled,
      conv.lead_intent,
      conv.lead_confidence,
      conv.next_action,
      conv.notes,
      conv.unread_count,
      conv.created_at,
      conv.updated_at,
      COALESCE(conv.is_pinned, false) as is_pinned,
      conv.pinned_at,
      COALESCE(conv.archived, false) as archived,
      conv.archived_at,
      (conv.context_token IS NOT NULL) as has_context_token,
      conv.context_token_meta,
      COALESCE(conv.last_message_at, conv.updated_at, conv.created_at) as last_message_at,
      COALESCE(lid_map.phone, l.phone, conv.remote_jid) as phone,
      lid_map.phone as mapped_phone,
      COALESCE(NULLIF(l.name, ''), lid_map.phone, conv.remote_jid, 'Contato') as name,
      l.is_blocked
    FROM conversations conv
    LEFT JOIN leads l ON l.id = conv.lead_id
    LEFT JOIN whatsapp_lid_mappings lid_map ON lid_map.lid = regexp_replace(COALESCE(conv.remote_jid, l.phone, ''), '@.*$', '')
  `;
}

async function createConversation({
  aiEnabled = true,
  companyId,
  contactId,
  remote_jid,
  lastMessage = '',
  lastMessageType = 'text',
  assignedAgent = null,
  funnelStage = 'new_lead',
  leadConfidence = 0,
  leadIntent = 'information',
  leadTemperature = 'cold',
  nextAction = 'educate',
  sessionId = 'main',
  status = 'open',
  summary = 'Conversa iniciada sem resumo disponível.',
  tags = [],
  unreadCount = 0,
}) {
  let resolvedJid = remote_jid;
  if (!resolvedJid) {
    const contactResult = await query(
      'SELECT phone FROM leads WHERE id = $1 LIMIT 1',
      [contactId]
    );
    if (contactResult.rows[0]?.phone) {
      const { normalizeWhatsappJid } = require('../../../services/whatsapp/shared/identifiers');
      resolvedJid = normalizeWhatsappJid(contactResult.rows[0].phone);
    } else {
      resolvedJid = `unknown_lead_${contactId}@s.whatsapp.net`;
    }
  }

  const result = await query(
    `
      INSERT INTO conversations (
        company_id,
        lead_id,
        remote_jid,
        session_id,
        status,
        lead_temperature,
        funnel_stage,
        agent_name,
        tags,
        summary,
        last_message,
        last_message_type,
        ai_enabled,
        lead_intent,
        lead_confidence,
        next_action,
        unread_count,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW())
      ON CONFLICT (company_id, session_id, remote_jid)
      DO UPDATE SET updated_at = NOW()
      RETURNING id
    `,
    [
      getCompanyId(companyId),
      contactId,
      resolvedJid,
      sessionId,
      status,
      leadTemperature,
      funnelStage,
      assignedAgent,
      tags,
      summary,
      lastMessage,
      lastMessageType,
      aiEnabled,
      leadIntent,
      leadConfidence,
      nextAction,
      unreadCount,
    ]
  );

  invalidateConversationCache(companyId);

  const convId = result.rows[0].id;
  console.log(`[TEMP_LOG] conversation.created - CONVERSATION_ID: "${convId}", PHONE: "${resolvedJid}", REMOTE_JID: "${resolvedJid}", SESSION_ID: "${sessionId}", MESSAGE_ID: "N/A", SOURCE: "conversationRepository.createConversation"`);

  return getConversationById(convId);
}

async function getConversationById(id, companyId) {
  if (!id) return null;
  const strId = String(id).trim();
  const isSafeInt = /^\d+$/.test(strId) && Number(strId) <= 2147483647;
  if (!isSafeInt) {
    const cleanPhone = strId.replace(/@.*$/, '').replace(/\D/g, '');
    if (cleanPhone.length >= 7) {
      const byPhone = await getConversationByPhone(cleanPhone, companyId);
      if (byPhone) return byPhone;
    }
    const result = await query(
      `${getBaseSelect()} WHERE conv.remote_jid = $1${companyId ? ' AND conv.company_id = $2' : ''} LIMIT 1`,
      companyId ? [strId, companyId] : [strId]
    );
    return mapConversation(result.rows[0]);
  }
  const result = await query(
    `${getBaseSelect()} WHERE conv.id = $1${companyId ? ' AND conv.company_id = $2' : ''} LIMIT 1`,
    companyId ? [id, companyId] : [id]
  );

  return mapConversation(result.rows[0]);
}

async function getConversationByContact(contactId, companyId, sessionId) {
  const values = [contactId, getCompanyId(companyId)];
  let whereClause = 'WHERE conv.lead_id = $1 AND conv.company_id = $2';

  if (sessionId) {
    values.push(sessionId);
    whereClause += ` AND conv.session_id = $${values.length}`;
  }

  const result = await query(
    `${getBaseSelect()} ${whereClause} ORDER BY conv.updated_at DESC LIMIT 1`,
    values
  );

  return mapConversation(result.rows[0]);
}

async function getConversationByPhone(phone, companyId, sessionId) {
  const { getPhoneAliases } = require('../../../services/whatsapp/shared/identifiers');
  const aliases = getPhoneAliases(phone);
  const values = [aliases, getCompanyId(companyId)];
  let whereClause = 'WHERE l.phone = ANY($1::text[]) AND conv.company_id = $2';

  if (sessionId) {
    values.push(sessionId);
    whereClause += ` AND conv.session_id = $${values.length}`;
  }

  const result = await query(
    `${getBaseSelect()} ${whereClause} ORDER BY conv.updated_at DESC LIMIT 1`,
    values
  );

  return mapConversation(result.rows[0]);
}

async function findByPhone(phone, companyId, sessionId) {
  return getConversationByPhone(phone, companyId, sessionId);
}

async function findOrCreateConversationByPhone({
  companyId,
  contactName,
  lastMessage = '',
  lastMessageType = 'text',
  phone,
  sessionId,
  aiEnabled = true,
}) {
  const { normalizePhone } = require('../../../services/whatsapp/shared/identifiers');
  const normalizedPhone = normalizePhone(phone);

  let conversation = await getConversationByPhone(normalizedPhone, companyId, sessionId);

  if (conversation) {
    return conversation;
  }

  let contact = await contactRepository.findContactByPhone(normalizedPhone, companyId);

  if (!contact) {
    contact = await contactRepository.createContact({
      companyId,
      name: contactName || normalizedPhone,
      phone: normalizedPhone,
    });
  }

  conversation = await createConversation({
    aiEnabled,
    companyId,
    contactId: contact.id,
    lastMessage,
    lastMessageType,
    sessionId: sessionId || 'main',
  });

  return conversation;
}

async function create({
  companyId,
  contactName,
  lastMessage = '',
  lastMessageType = 'text',
  phone,
  sessionId,
}) {
  return findOrCreateConversationByPhone({
    companyId,
    contactName,
    lastMessage,
    lastMessageType,
    phone,
    sessionId,
  });
}

async function updateConversationSummary(conversationId, summary) {
  const result = await query(
    `
      UPDATE conversations
      SET summary = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING id
    `,
    [summary, conversationId]
  );

  if (!result.rows[0]) {
    return null;
  }

  const updatedConversation = await getConversationById(result.rows[0].id);
  invalidateConversationCache(updatedConversation.company_id);

  return updatedConversation;
}

async function updateLeadTemperature(conversationId, leadTemperature) {
  const result = await query(
    `
      UPDATE conversations
      SET lead_temperature = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING id
    `,
    [leadTemperature, conversationId]
  );

  if (!result.rows[0]) {
    return null;
  }

  const updatedConversation = await getConversationById(result.rows[0].id);
  invalidateConversationCache(updatedConversation.company_id);

  return updatedConversation;
}

async function updateConversationState(conversationId, fields = {}, companyId, options = {}) {
  let targetId = conversationId;
  if (typeof conversationId === 'string' && (conversationId.includes('@') || conversationId.length >= 10)) {
    const cleanPhone = conversationId.replace(/@.*$/, '').replace(/\D/g, '');
    if (cleanPhone.length >= 7) {
      const conv = await getConversationByPhone(cleanPhone, companyId);
      if (conv?.id) {
        targetId = conv.id;
      } else {
        const jidResult = await query(
          `SELECT id FROM conversations WHERE remote_jid = $1${companyId ? ' AND company_id = $2' : ''} LIMIT 1`,
          companyId ? [conversationId, companyId] : [conversationId]
        );
        if (jidResult.rows[0]?.id) {
          targetId = jidResult.rows[0].id;
        } else {
          return null;
        }
      }
    }
  }

  if (!targetId || isNaN(Number(targetId))) {
    return null;
  }

  const mapping = {
    aiEnabled: 'ai_enabled',
    ai_reactivate_at: 'ai_reactivate_at',
    agent_name: 'agent_name',
    funnel_stage: 'funnel_stage',
    lastMessage: 'last_message',
    lastMessageType: 'last_message_type',
    lastMessageAt: 'last_message_at',
    last_message_at: 'last_message_at',
    lead_confidence: 'lead_confidence',
    lead_intent: 'lead_intent',
    lead_temperature: 'lead_temperature',
    next_action: 'next_action',
    notes: 'notes',
    session_id: 'session_id',
    status: 'status',
    summary: 'summary',
    tags: 'tags',
    whatsapp_labels: 'whatsapp_labels',
    whatsappLabels: 'whatsapp_labels',
    pinned_quick_replies: 'pinned_quick_replies',
    pinnedQuickReplies: 'pinned_quick_replies',
    unreadCount: 'unread_count',
    unread_count: 'unread_count',
    updatedAt: 'updated_at',
    is_pinned: 'is_pinned',
    pinned: 'is_pinned',
    pinned_at: 'pinned_at',
    archived: 'archived',
    archived_at: 'archived_at',
  };

  if (typeof fields.is_pinned !== 'undefined' || typeof fields.pinned !== 'undefined') {
    const isPinned = Boolean(fields.is_pinned ?? fields.pinned);
    fields.is_pinned = isPinned;
    if (typeof fields.pinned_at === 'undefined') {
      fields.pinned_at = isPinned ? new Date() : null;
    }
  }

  if (typeof fields.archived !== 'undefined') {
    const isArchived = Boolean(fields.archived);
    fields.archived = isArchived;
    if (typeof fields.archived_at === 'undefined') {
      fields.archived_at = isArchived ? new Date() : null;
    }
    if (isArchived && typeof fields.status === 'undefined') {
      fields.status = 'archived';
    } else if (!isArchived && fields.status === 'archived') {
      fields.status = 'open';
    }
  }

  const updates = [];
  const values = [];
  const assignedColumns = new Set();

  for (const [key, column] of Object.entries(mapping)) {
    if (typeof fields[key] === 'undefined' || assignedColumns.has(column)) {
      continue;
    }

    assignedColumns.add(column);
    values.push(fields[key]);
    updates.push(`${column} = $${values.length}`);
  }

  if (!options.preserveUpdatedAt && !assignedColumns.has('updated_at')) {
    assignedColumns.add('updated_at');
    updates.push('updated_at = NOW()');
  }

  if (
    (typeof fields.lastMessage !== 'undefined' || typeof fields.last_message !== 'undefined') &&
    typeof fields.lastMessageAt === 'undefined' &&
    typeof fields.last_message_at === 'undefined' &&
    !assignedColumns.has('last_message_at')
  ) {
    assignedColumns.add('last_message_at');
    updates.push('last_message_at = NOW()');
  }

  if (!updates.length) {
    return getConversationById(targetId, companyId);
  }

  values.push(targetId);
  const idPlaceholder = values.length;
  if (companyId) values.push(companyId);

  const result = await query(
    `
      UPDATE conversations
      SET ${updates.join(', ')}
      WHERE id = $${idPlaceholder}${companyId ? ` AND company_id = $${values.length}` : ''}
      RETURNING id
    `,
    values
  );

  if (!result.rows[0]) {
    return null;
  }

  const updatedConversation = await getConversationById(result.rows[0].id, companyId);
  if (!options.skipCacheInvalidation) {
    invalidateConversationCache(updatedConversation.company_id);
  }

  if (!options.preserveUpdatedAt) {
    console.log(`[TEMP_LOG] conversation.updated - CONVERSATION_ID: "${updatedConversation.id}", PHONE: "${updatedConversation.phone || ''}", REMOTE_JID: "${updatedConversation.remoteJid || updatedConversation.remote_jid || ''}", SESSION_ID: "${updatedConversation.sessionId || updatedConversation.session_id || ''}", MESSAGE_ID: "N/A", SOURCE: "conversationRepository.updateConversationState"`);
  }

  return updatedConversation;
}

async function updateConversationAIEnabled(phone, aiEnabled, companyId) {
  const result = await query(
    `
      UPDATE conversations conv
      SET ai_enabled = $1, updated_at = NOW()
      FROM leads l
      WHERE conv.lead_id = l.id
        AND l.phone = $2
        AND conv.company_id = $3
      RETURNING conv.id
    `,
    [aiEnabled, phone, getCompanyId(companyId)]
  );

  if (!result.rows[0]) {
    return null;
  }

  const updatedConversation = await getConversationById(result.rows[0].id);
  invalidateConversationCache(updatedConversation.company_id);

  return updatedConversation;
}

async function updateConversationAfterMessage(conversationId, content, type = 'text', messageTimestamp = null) {
  const ts = messageTimestamp ? new Date(messageTimestamp) : new Date();
  const result = await query(
    `
      UPDATE conversations
      SET last_message = $1,
          last_message_type = $2,
          last_message_at = $3,
          archived = CASE WHEN remote_jid LIKE '%@g.us' THEN archived ELSE false END,
          archived_at = CASE WHEN remote_jid LIKE '%@g.us' THEN archived_at ELSE NULL END,
          status = CASE WHEN status = 'archived' THEN 'open' ELSE status END,
          updated_at = NOW()
      WHERE id = $4
      RETURNING id
    `,
    [content || '', type || 'text', ts, conversationId]
  );

  if (!result.rows[0]) {
    return null;
  }

  const updatedConversation = await getConversationById(result.rows[0].id);

  if (updatedConversation) {
    invalidateConversationCache(updatedConversation.company_id);
  }

  return updatedConversation;
}

async function listConversations(companyId, limit = 50, options = {}) {
  const hasOffset = options?.offset !== undefined && options?.offset !== null;
  const offset = Math.max(0, Math.min(2147483647, Math.floor(Number(options?.offset) || 0)));
  const requestedSessionId = options?.sessionId ? String(options.sessionId).trim() : '';
  const search = String(options?.search || '').trim().slice(0, 100);
  const strictSession = options?.strictSession === true;
  const requireMessages = options?.requireMessages === true;
  const filter = options?.filter || (options?.archived ? 'archived' : null);
  const recentOnly = options?.recentOnly === true;
  const cacheKey = `${getCacheKey(companyId, limit, requestedSessionId || null)}:offset:${hasOffset ? offset : 0}:${requireMessages ? 'with-messages' : 'all'}:${strictSession ? 'strict' : 'fallback'}:${filter || 'none'}:${recentOnly ? 'recent30d' : 'all-dates'}:${encodeURIComponent(search)}`;

  if (options.useCache !== false) {
    const cached = readCache(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const values = [getCompanyId(companyId)];
  let whereClause = 'WHERE conv.company_id = $1';

  if (requestedSessionId) {
    values.push(requestedSessionId);
    if (requestedSessionId === 'main' || requestedSessionId === 'default') {
      whereClause += ` AND (conv.session_id = $${values.length} OR conv.session_id IS NULL OR conv.session_id = '')`;
    } else {
      whereClause += ` AND conv.session_id = $${values.length}`;
    }
  }

  if (requireMessages) {
    whereClause += ' AND EXISTS (SELECT 1 FROM messages msg WHERE msg.conversation_id = conv.id)';
  }

  if (filter === 'archived' || options?.archived === true) {
    whereClause += " AND (conv.archived = true OR conv.status = 'archived') AND (NULLIF(BTRIM(conv.last_message), '') IS NOT NULL OR EXISTS (SELECT 1 FROM messages msg WHERE msg.conversation_id = conv.id) OR conv.context_token IS NOT NULL)";
  } else if (filter === 'unread') {
    whereClause += " AND conv.unread_count > 0 AND (COALESCE(conv.archived, false) = false AND (conv.status IS NULL OR conv.status != 'archived'))";
  } else if (filter === 'ai') {
    whereClause += " AND conv.ai_enabled = true AND (COALESCE(conv.archived, false) = false AND (conv.status IS NULL OR conv.status != 'archived'))";
  } else if (filter === 'all' || options?.includeArchived === true) {
    // Include both active and archived conversations for unified CRM / contacts metrics
  } else if (filter === 'active' || options?.status === 'active' || options?.status === 'open' || !search) {
    whereClause += " AND (COALESCE(conv.archived, false) = false AND (conv.status IS NULL OR conv.status != 'archived'))";
  }

  if (recentOnly) {
    values.push(RECENT_CONVERSATION_DAYS);
    whereClause += ` AND ${buildRecentConversationCondition(`$${values.length}`, 'conv')}`;
  } else if (search) {
    whereClause += ` AND (
      NULLIF(BTRIM(conv.last_message), '') IS NOT NULL
      OR EXISTS (SELECT 1 FROM messages msg WHERE msg.conversation_id = conv.id)
      OR conv.context_token IS NOT NULL
    )`;
  }

  let searchClause = '';
  if (search) {
    const literalPattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    values.push(literalPattern);
    const patternIndex = values.length;
    searchClause = `WHERE (name ILIKE $${patternIndex} OR phone ILIKE $${patternIndex} OR last_message ILIKE $${patternIndex}`;
    if (/^[+\d\s().-]+$/.test(search)) {
      const digits = search.replace(/\D/g, '');
      if (digits) {
        values.push(`%${digits}%`);
        searchClause += ` OR regexp_replace(phone, '[^0-9]', '', 'g') LIKE $${values.length}`;
      }
    }
    searchClause += ')';
  }
  values.push(limit);
  const limitIdx = values.length;
  let offsetClause = '';
  if (hasOffset) {
    values.push(offset);
    offsetClause = ` OFFSET $${values.length}`;
  }

  const result = await query(
    `
      WITH deduplicated AS (
        SELECT DISTINCT ON (conv.company_id, COALESCE(NULLIF(lid_map.phone, ''), conv.remote_jid, l.phone, conv.id::text), COALESCE(NULLIF(conv.session_id, ''), 'main'))
          conv.id,
          conv.company_id,
          conv.lead_id,
          conv.session_id,
          conv.remote_jid,
          conv.status,
          conv.lead_temperature,
          conv.funnel_stage,
          conv.agent_name,
          conv.tags,
      COALESCE(conv.whatsapp_labels, '{}') AS whatsapp_labels,
      COALESCE(conv.pinned_quick_replies, '{}') AS pinned_quick_replies,
          conv.summary,
          conv.last_message,
          conv.last_message_type,
          conv.ai_enabled,
          conv.lead_intent,
          conv.lead_confidence,
          conv.next_action,
          conv.notes,
          conv.unread_count,
          conv.created_at,
          conv.updated_at,
          COALESCE(conv.is_pinned, false) as is_pinned,
          conv.pinned_at,
          COALESCE(conv.archived, false) as archived,
          conv.archived_at,
          (conv.context_token IS NOT NULL) as has_context_token,
          conv.context_token_meta,
          COALESCE(conv.last_message_at, (SELECT MAX(COALESCE(m.timestamp, m.created_at)) AT TIME ZONE 'UTC' FROM messages m WHERE m.conversation_id = conv.id), conv.created_at) as last_message_at,
          COALESCE(lid_map.phone, l.phone, conv.remote_jid) as phone,
          lid_map.phone as mapped_phone,
          COALESCE(NULLIF(l.name, ''), lid_map.phone, conv.remote_jid, 'Contato') as name,
          l.is_blocked
        FROM conversations conv
        LEFT JOIN leads l ON l.id = conv.lead_id
        LEFT JOIN whatsapp_lid_mappings lid_map ON lid_map.lid = regexp_replace(COALESCE(conv.remote_jid, l.phone, ''), '@.*$', '')
        ${whereClause}
        ORDER BY
          conv.company_id,
          COALESCE(NULLIF(lid_map.phone, ''), conv.remote_jid, l.phone, conv.id::text),
          COALESCE(NULLIF(conv.session_id, ''), 'main'),
          COALESCE(conv.last_message_at, (SELECT MAX(COALESCE(m.timestamp, m.created_at)) AT TIME ZONE 'UTC' FROM messages m WHERE m.conversation_id = conv.id), conv.created_at) DESC,
          conv.id DESC
      ),
      filtered AS (
        SELECT *
        FROM deduplicated
        ${searchClause}
      )
      SELECT *
      FROM filtered
      ORDER BY is_pinned DESC, last_message_at DESC, id DESC
      LIMIT $${limitIdx}${offsetClause}
    `,
    values
  );

  const conversations = result.rows.map(mapConversation);
  writeCache(cacheKey, conversations);

  // Return a copy so later mutations by the caller don't pollute the cache.
  return conversations.slice();
}

async function deleteConversation(conversationId) {
  const result = await query('DELETE FROM conversations WHERE id = $1 RETURNING company_id', [conversationId]);
  await query('DELETE FROM messages WHERE conversation_id = $1', [conversationId]);

  if (result.rows[0]) {
    invalidateConversationCache(result.rows[0].company_id);
    return true;
  }
  return false;
}

module.exports = {
  RECENT_CONVERSATION_DAYS,
  buildRecentConversationCondition,
  create,
  createConversation,
  deleteConversation,
  findByPhone,
  findOrCreateConversationByPhone,
  getConversationByContact,
  getConversationById,
  getConversationByPhone,
  invalidateConversationCache,
  listConversations,
  updateConversationAfterMessage,
  updateConversationAIEnabled,
  updateConversationState,
  updateConversationSummary,
  updateLeadTemperature,
};
