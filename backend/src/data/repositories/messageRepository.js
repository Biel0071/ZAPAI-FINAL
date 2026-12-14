const db = require('../../infrastructure/config/database');
const { extractEmojis } = require('../../../services/messageEmoji');

function mapMessage(row) {
  if (!row) {
    return null;
  }

  const rawText = row.content || row.text || '';
  const metadataSplitToken = '\n[META]';
  let parsedMetadata = {};
  let cleanContent = rawText;

  if (typeof rawText === 'string' && rawText.includes(metadataSplitToken)) {
    const [baseText, metadataJson] = rawText.split(metadataSplitToken);
    cleanContent = baseText;

    try {
      parsedMetadata = JSON.parse(metadataJson || '{}');
    } catch {
      parsedMetadata = {};
    }
  }

  const isAI = Boolean(
    row.sender === 'ai' ||
    row.sender === 'bot' ||
    row.sender === 'campaign' ||
    row.message_origin === 'ai' ||
    row.message_origin === 'campaign' ||
    row.origin === 'ai' ||
    row.origin === 'campaign' ||
    (parsedMetadata && (parsedMetadata.source === 'ai' || parsedMetadata.ai_response || parsedMetadata.campaignId || parsedMetadata.campaign_id))
  );

  const resolvedMessageTime = row.timestamp || row.created_at || new Date().toISOString();
  const isoMessageTime = resolvedMessageTime instanceof Date ? resolvedMessageTime.toISOString() : String(resolvedMessageTime);

  const analysisJson = row.analysis_json && typeof row.analysis_json === 'object' ? row.analysis_json : (parsedMetadata || null);
  const transcription =
    typeof analysisJson?.transcription === 'string' && analysisJson.transcription.trim()
      ? analysisJson.transcription.trim()
      : typeof row.transcription === 'string' && row.transcription.trim()
        ? row.transcription.trim()
        : null;

  return {
    content: cleanContent,
    conversationId: row.conversation_id,
    createdAt: isoMessageTime,
    direction:
      row.direction ||
      ((typeof row.from_me === 'boolean' ? row.from_me : row.fromMe) ? 'outgoing' : 'incoming'),
    emojis: extractEmojis(row.content || row.text || ''),
    from:
      row.sender ||
      ((typeof row.from_me === 'boolean' ? row.from_me : row.fromMe) ? 'agent' : 'client'),
    fromMe:
      typeof row.from_me === 'boolean'
        ? row.from_me
        : typeof row.fromMe === 'boolean'
          ? row.fromMe
          : row.sender === 'agent',
    id: row.id,
    whatsappMessageId: row.whatsapp_message_id || null,
    remoteJid: row.remote_jid || null,
    participantJid: row.participant_jid || null,
    fileName: parsedMetadata.fileName || null,
    mediaPath: row.media_path || row.media_url,
    mediaType:
      (row.media_type || row.type) && (row.media_type || row.type) !== 'text'
        ? row.media_type || row.type
        : null,
    mimeType: parsedMetadata.mimeType || null,
    hash: parsedMetadata.hash || null,
    phone: row.phone,
    sessionId: row.session_id || 'default',
    size: typeof parsedMetadata.size === 'number' ? parsedMetadata.size : null,
    status:
      row.status ||
      ((typeof row.from_me === 'boolean' ? row.from_me : row.fromMe) ? 'sent' : 'received'),
    text: cleanContent,
    timestamp: isoMessageTime,
    type: row.media_type || row.type || 'text',
    sender: row.sender || ((typeof row.from_me === 'boolean' ? row.from_me : row.fromMe) ? 'agent' : 'client'),
    origin: row.message_origin || row.origin || null,
    message_origin: row.message_origin || row.origin || null,
    analysis_json: analysisJson,
    transcription,
    metadata: parsedMetadata || analysisJson || null,
    isAI,
  };
}

async function createMessage(data) {
  const metadata = {
    fileName: data.fileName || null,
    mimeType: data.mimeType || null,
    size: typeof data.size === 'number' ? data.size : null,
    hash: data.hash || null,
  };
  const hasMetadata = Boolean(metadata.fileName || metadata.mimeType || metadata.size || metadata.hash);
  const safeText = data.text || '';
  const storedText = hasMetadata
    ? `${safeText}\n[META]${JSON.stringify(metadata)}`
    : safeText;

  const query = `
    INSERT INTO messages (
      company_id,
      conversation_id,
      phone,
      text,
      content,
      media_type,
      media_path,
      from_me,
      status,
      session_id,
      timestamp,
      created_at,
      sender,
      direction,
      whatsapp_message_id,
      remote_jid,
      participant_jid,
      message_origin,
      analysis_json,
      type
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
    RETURNING *
  `;

  const values = [
    data.companyId || 'default',
    data.conversationId || null,
    data.phone || null,
    storedText,
    storedText,
    data.mediaType || null,
    data.mediaPath || null,
    data.fromMe || false,
    data.status || (data.fromMe ? 'sent' : 'received'),
    data.sessionId || 'main',
    data.timestamp || data.createdAt || new Date(),
    data.createdAt || new Date(),
    data.sender || (data.fromMe ? 'agent' : 'client'),
    data.direction || (data.fromMe ? 'outgoing' : 'incoming'),
    data.whatsappMessageId || null,
    data.remoteJid || null,
    data.participantJid || null,
    ['human', 'ai', 'automation', 'campaign', 'whatsapp_device', 'quick_reply'].includes(data.origin) ? data.origin : (data.sender === 'campaign' ? 'campaign' : 'unknown'),
    data.analysis_json || data.metadata || {},
    data.type || data.mediaType || 'text',
  ];

  const result = await db.query(query, values);
  const msgRow = result.rows[0];
  console.log(`[TEMP_LOG] message.created - CONVERSATION_ID: "${msgRow.conversation_id}", PHONE: "${msgRow.phone}", REMOTE_JID: "${msgRow.phone || ''}", SESSION_ID: "${msgRow.session_id}", MESSAGE_ID: "${msgRow.id}", SOURCE: "messageRepository.createMessage"`);

  return mapMessage(msgRow);
}

async function create({
  companyId,
  content = '',
  conversationId,
  createdAt,
  fileName = null,
  fromMe = false,
  mediaPath = null,
  mimeType = null,
  messageType = 'text',
  phone = null,
  sessionId,
  size = null,
  status = 'received',
  timestamp,
  hash = null,
  sender,
  direction,
  whatsappMessageId = null,
  remoteJid = null,
  participantJid = null,
  origin = 'unknown',
}) {
  return createMessage({
    companyId,
    conversationId,
    createdAt,
    fileName,
    fromMe,
    mediaPath,
    mediaType: messageType || 'text',
    mimeType,
    phone,
    sessionId,
    size,
    status,
    timestamp,
    text: content,
    hash,
    sender,
    direction,
    whatsappMessageId,
    remoteJid,
    participantJid,
    origin,
  });
}

async function getMessagesByConversation(conversationId, options = {}) {
  const limit = Math.max(1, Math.min(Number(options.limit) || 100, 200));
  const before = options.before ? new Date(String(options.before)) : null;
  const beforeId = /^\d+$/.test(String(options.beforeId || '')) ? Number(options.beforeId) : null;
  const companyId = options.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
  const isNumeric = /^\d+$/.test(String(conversationId || ''));

  // 1. Resolve conversation metadata (lead_id, remote_jid, phone, session_id)
  let targetConv = null;
  if (isNumeric) {
    try {
      const convRes = await db.query(
        `SELECT conv.id, conv.lead_id, conv.remote_jid, conv.session_id, l.phone
         FROM conversations conv
         LEFT JOIN leads l ON l.id = conv.lead_id
         WHERE conv.id = $1 AND conv.company_id = $2
         LIMIT 1`,
        [Number(conversationId), companyId]
      );
      targetConv = convRes.rows[0] || null;
    } catch (_) {}
  }

  const { getPhoneAliases } = require('../../../services/whatsapp/shared/identifiers');

  if (!targetConv) {
    try {
      const cleanId = String(conversationId || '').replace(/^chat-/, '').trim();
      const lookupAliases = getPhoneAliases(cleanId);
      const convRes = await db.query(
        `SELECT conv.id, conv.lead_id, conv.remote_jid, conv.session_id, l.phone
         FROM conversations conv
         LEFT JOIN leads l ON l.id = conv.lead_id
         WHERE conv.company_id = $1
           AND (conv.remote_jid = $2 OR l.phone = ANY($3::text[]) OR conv.remote_jid = ANY($3::text[]))
         ORDER BY conv.updated_at DESC
         LIMIT 1`,
        [companyId, cleanId, lookupAliases]
      );
      targetConv = convRes.rows[0] || null;
    } catch (_) {}
  }

  const resolvedConvId = targetConv?.id || (isNumeric ? Number(conversationId) : null);
  const contactPhone = targetConv?.phone || (!isNumeric ? String(conversationId || '').replace(/^chat-/, '').trim() : '');
  const aliases = contactPhone ? getPhoneAliases(contactPhone) : [];
  const jidCandidates = new Set();
  if (targetConv?.remote_jid) jidCandidates.add(targetConv.remote_jid);
  for (const a of aliases) {
    jidCandidates.add(a);
    if (!a.includes('@')) {
      jidCandidates.add(`${a}@s.whatsapp.net`);
    }
  }
  if (!contactPhone && targetConv?.remote_jid) {
    const digits = targetConv.remote_jid.replace(/\D/g, '');
    if (digits.length >= 8) {
      for (const a of getPhoneAliases(digits)) {
        jidCandidates.add(a);
        if (!a.includes('@')) jidCandidates.add(`${a}@s.whatsapp.net`);
      }
    }
  }
  const jidList = Array.from(jidCandidates);

  const values = [companyId];
  let convIdIdx = null;
  if (resolvedConvId) {
    values.push(resolvedConvId);
    convIdIdx = values.length;
  }

  let beforeClause = '';
  if (before && !Number.isNaN(before.getTime())) {
    values.push(before);
    const beforeIdx = values.length;
    if (beforeId) {
      values.push(beforeId);
      const beforeIdIdx = values.length;
      beforeClause = ` AND (COALESCE(m.timestamp, m.created_at), m.id) < ($${beforeIdx}, $${beforeIdIdx}::integer)`;
    } else {
      beforeClause = ` AND COALESCE(m.timestamp, m.created_at) < $${beforeIdx}`;
    }
  }

  values.push(limit);
  const limitIdx = values.length;

  let queryText = '';
  if (convIdIdx) {
    // Fast path: query directly by indexed conversation_id first (executes in <2ms)
    const primaryValues = [companyId, resolvedConvId];
    let fastBeforeClause = '';
    if (before && !Number.isNaN(before.getTime())) {
      primaryValues.push(before);
      if (beforeId) {
        primaryValues.push(beforeId);
        fastBeforeClause = ` AND (COALESCE(m.timestamp, m.created_at), m.id) < ($3, $4::integer)`;
      } else {
        fastBeforeClause = ` AND COALESCE(m.timestamp, m.created_at) < $3`;
      }
    }
    primaryValues.push(limit);
    const fastLimitIdx = primaryValues.length;

    const fastQuery = `
      SELECT * FROM (
        SELECT m.id,
               COALESCE(m.conversation_id, $2) AS conversation_id,
               COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
               COALESCE(m.media_type, m.type, 'text') AS type,
               COALESCE(m.content, m.text, '') AS content,
               COALESCE(m.media_path, m.media_url) AS media_url,
               COALESCE(m.timestamp, m.created_at) AS timestamp,
               COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
               m.created_at,
               m.session_id,
               m.phone,
               m.text,
               m.media_type,
               m.media_path,
               m.from_me,
               m.whatsapp_message_id,
               m.remote_jid,
               m.participant_jid,
               m.message_origin,
               m.analysis_json
        FROM messages m
        WHERE m.company_id = $1
          AND m.conversation_id = $2
          ${fastBeforeClause}
        ORDER BY COALESCE(m.timestamp, m.created_at) DESC, m.id DESC
        LIMIT $${fastLimitIdx}
      ) recent
      ORDER BY COALESCE(recent.timestamp, recent.created_at) ASC, recent.id ASC
    `;

    try {
      const fastRes = await db.query(fastQuery, primaryValues);
      if (fastRes.rows.length > 0) {
        const seen = new Set();
        const deduplicated = [];
        for (const row of fastRes.rows) {
          const key = row.whatsapp_message_id || `id-${row.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            deduplicated.push(row);
          }
        }
        return deduplicated.map(mapMessage);
      }
    } catch (_) {}

    // Fallback path: if conversation_id had 0 messages (e.g. unlinked session / orphan messages)
    const jidIdx = jidList.length > 0 ? (values.push(jidList), values.length) : null;
    const aliasIdx = aliases.length > 0 ? (values.push(aliases), values.length) : null;
    const fallbackWhere = [];
    if (jidIdx) fallbackWhere.push(`m.remote_jid = ANY($${jidIdx}::text[])`);
    if (aliasIdx) fallbackWhere.push(`m.phone = ANY($${aliasIdx}::text[])`);

    const fallbackBranch = fallbackWhere.length > 0
      ? `UNION ALL
         SELECT m.id,
                COALESCE(m.conversation_id, $${convIdIdx}) AS conversation_id,
                COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
                COALESCE(m.media_type, m.type, 'text') AS type,
                COALESCE(m.content, m.text, '') AS content,
                COALESCE(m.media_path, m.media_url) AS media_url,
                COALESCE(m.timestamp, m.created_at) AS timestamp,
                COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
                m.created_at,
                m.session_id,
                m.phone,
                m.text,
                m.media_type,
                m.media_path,
                m.from_me,
                m.whatsapp_message_id,
                m.remote_jid,
                m.participant_jid,
                m.message_origin,
                m.analysis_json
         FROM messages m
         WHERE m.company_id = $1
           AND m.conversation_id IS NULL
           AND (${fallbackWhere.join(' OR ')})
           ${beforeClause}`
      : '';

    queryText = `
      SELECT * FROM (
        SELECT m.id,
               COALESCE(m.conversation_id, $${convIdIdx}) AS conversation_id,
               COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
               COALESCE(m.media_type, m.type, 'text') AS type,
               COALESCE(m.content, m.text, '') AS content,
               COALESCE(m.media_path, m.media_url) AS media_url,
               COALESCE(m.timestamp, m.created_at) AS timestamp,
               COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
               m.created_at,
               m.session_id,
               m.phone,
               m.text,
               m.media_type,
               m.media_path,
               m.from_me,
               m.whatsapp_message_id,
               m.remote_jid,
               m.participant_jid,
               m.message_origin,
               m.analysis_json
        FROM messages m
        WHERE m.company_id = $1
          AND m.conversation_id = $${convIdIdx}
          ${beforeClause}
        ${fallbackBranch}
        ORDER BY COALESCE(timestamp, created_at) DESC, id DESC
        LIMIT $${limitIdx}
      ) recent
      ORDER BY COALESCE(recent.timestamp, recent.created_at) ASC, recent.id ASC
    `;
  } else {
    const matchConditions = [];
    if (jidList.length > 0) {
      values.push(jidList);
      matchConditions.push(`m.remote_jid = ANY($${values.length}::text[])`);
    }
    if (aliases.length > 0) {
      values.push(aliases);
      matchConditions.push(`m.phone = ANY($${values.length}::text[])`);
    }
    const whereCond = matchConditions.length > 0 ? matchConditions.join(' OR ') : '1=0';

    queryText = `
      SELECT * FROM (
        SELECT m.id,
               m.conversation_id,
               COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
               COALESCE(m.media_type, m.type, 'text') AS type,
               COALESCE(m.content, m.text, '') AS content,
               COALESCE(m.media_path, m.media_url) AS media_url,
               COALESCE(m.timestamp, m.created_at) AS timestamp,
               COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
               m.created_at,
               m.session_id,
               m.phone,
               m.text,
               m.media_type,
               m.media_path,
               m.from_me,
               m.whatsapp_message_id,
               m.remote_jid,
               m.participant_jid,
               m.message_origin,
               m.analysis_json
        FROM messages m
        WHERE m.company_id = $1
          AND (${whereCond})
          ${beforeClause}
        ORDER BY COALESCE(timestamp, created_at) DESC, id DESC
        LIMIT $${limitIdx}
      ) recent
      ORDER BY COALESCE(recent.timestamp, recent.created_at) ASC, recent.id ASC
    `;
  }

  const result = await db.query(queryText, values);

  const seen = new Set();
  const deduplicated = [];
  for (const row of result.rows) {
    const key = row.whatsapp_message_id || `id-${row.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduplicated.push(row);
    }
  }

  return deduplicated.map(mapMessage);
}

async function findByConversationId(conversationId, companyId) {
  return getMessagesByConversation(conversationId, { companyId });
}

async function getMessagesByPhone(phone, companyId, sessionId) {
  const { getPhoneAliases } = require('../../../services/whatsapp/shared/identifiers');
  const cleanPhone = String(phone || '').replace(/^chat-/, '').trim();
  const aliases = getPhoneAliases(cleanPhone);
  const compId = companyId || process.env.DEFAULT_COMPANY_ID || 'default';
  const jidCandidates = new Set(aliases);
  for (const a of aliases) {
    if (!a.includes('@')) {
      jidCandidates.add(`${a}@s.whatsapp.net`);
    }
  }
  const jidList = Array.from(jidCandidates);

  const values = [compId, aliases, jidList];
  let sessionClause = '';
  if (sessionId) {
    values.push(sessionId);
    sessionClause = ` AND (m.session_id = $${values.length} OR conv.session_id = $${values.length} OR m.session_id IS NULL)`;
  }

  const result = await db.query(
    `
      SELECT m.id,
             m.conversation_id,
             COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
             COALESCE(m.media_type, m.type, 'text') AS type,
             COALESCE(m.content, m.text, '') AS content,
             COALESCE(m.media_path, m.media_url) AS media_url,
               COALESCE(m.timestamp, m.created_at) AS timestamp,
             COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
             m.created_at,
             COALESCE(m.session_id, conv.session_id) AS session_id,
             COALESCE(l.phone, m.phone) AS phone,
             m.text,
             m.media_type,
             m.media_path,
             m.from_me,
             m.whatsapp_message_id,
             m.remote_jid,
             m.participant_jid,
             m.message_origin
      FROM messages m
      LEFT JOIN conversations conv ON conv.id = m.conversation_id
      LEFT JOIN leads l ON l.id = conv.lead_id
      WHERE m.company_id = $1
        AND (l.phone = ANY($2::text[]) OR m.phone = ANY($2::text[]) OR m.remote_jid = ANY($3::text[]))
        ${sessionClause}
      ORDER BY m.timestamp ASC, m.id ASC
    `,
    values
  );

  const seen = new Set();
  const deduplicated = [];
  for (const row of result.rows) {
    const key = row.whatsapp_message_id || `id-${row.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduplicated.push(row);
    }
  }

  return deduplicated.map(mapMessage);
}

async function getLastMessage(conversationId) {
  const result = await db.query(
    `
      SELECT m.id,
        m.conversation_id,
        COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
        COALESCE(m.media_type, m.type, 'text') AS type,
        COALESCE(m.content, m.text, '') AS content,
        COALESCE(m.media_path, m.media_url) AS media_url,
        COALESCE(m.timestamp, m.created_at) AS timestamp,
        COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
        m.created_at,
        COALESCE(m.session_id, conv.session_id) AS session_id,
        l.phone,
        m.text,
        m.media_type,
        m.media_path,
        m.from_me,
        m.whatsapp_message_id,
        m.remote_jid,
        m.participant_jid,
        m.message_origin
      FROM messages m
      INNER JOIN conversations conv ON conv.id = m.conversation_id
      INNER JOIN leads l ON l.id = conv.lead_id
      WHERE m.conversation_id = $1
      ORDER BY m.timestamp DESC, m.id DESC
      LIMIT 1
    `,
    [conversationId]
  );

  return mapMessage(result.rows[0]);
}

async function listRecentMessages(limit = 2000, companyId) {
  const result = await db.query(
    `
      SELECT m.id,
        m.conversation_id,
        COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
        COALESCE(m.media_type, m.type, 'text') AS type,
        COALESCE(m.content, m.text, '') AS content,
        COALESCE(m.media_path, m.media_url) AS media_url,
        COALESCE(m.timestamp, m.created_at) AS timestamp,
        COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
        m.created_at,
        COALESCE(m.session_id, conv.session_id) AS session_id,
        l.phone,
        m.text,
        m.media_type,
        m.media_path,
        m.from_me,
        m.whatsapp_message_id,
        m.remote_jid,
        m.participant_jid,
        m.message_origin
      FROM messages m
      INNER JOIN conversations conv ON conv.id = m.conversation_id
      INNER JOIN leads l ON l.id = conv.lead_id
      WHERE conv.company_id = $1
      ORDER BY m.timestamp DESC, m.id DESC
      LIMIT $2
    `,
    [companyId || process.env.DEFAULT_COMPANY_ID || 'default', limit]
  );

  return result.rows.reverse().map(mapMessage);
}

async function findById(messageId, companyId) {
  const numericId = Number(messageId);
  if (!Number.isFinite(numericId)) return null;
  const cleanCompany = companyId ? String(companyId).trim() : '';
  const companyFilter = cleanCompany
    ? ` AND (m.company_id = $2 OR ($2 IN ('default', '1') AND m.company_id IN ('default', '1')))`
    : '';
  const result = await db.query(
    `
      SELECT m.id,
        m.conversation_id,
        COALESCE(m.sender, CASE WHEN m.from_me THEN 'agent' ELSE 'client' END) AS sender,
        COALESCE(m.media_type, m.type, 'text') AS type,
        COALESCE(m.content, m.text, '') AS content,
        COALESCE(m.media_path, m.media_url) AS media_url,
        COALESCE(m.timestamp, m.created_at) AS timestamp,
        COALESCE(m.status, CASE WHEN m.from_me THEN 'sent' ELSE 'received' END) AS status,
        m.created_at,
        COALESCE(m.session_id, conv.session_id) AS session_id,
        l.phone,
        m.text,
        m.media_type,
        m.media_path,
        m.from_me,
        m.whatsapp_message_id,
        m.remote_jid,
        m.participant_jid,
        m.message_origin,
        m.analysis_json,
        m.transcription,
        m.history_item_id
      FROM messages m
      LEFT JOIN conversations conv ON conv.id = m.conversation_id
      LEFT JOIN leads l ON l.id = conv.lead_id
      WHERE m.id = $1${companyFilter}
      LIMIT 1
    `,
    cleanCompany ? [numericId, cleanCompany] : [numericId]
  );

  return result.rows[0] ? mapMessage(result.rows[0]) : null;
}

async function findByWhatsappMessageId(whatsappMessageId) {
  if (!whatsappMessageId) return null;
  const result = await db.query(
    `SELECT * FROM messages WHERE whatsapp_message_id = $1 ORDER BY id DESC LIMIT 1`,
    [whatsappMessageId]
  );
  return mapMessage(result.rows[0]);
}

async function markOrigin(messageId, origin) {
  if (!messageId || origin !== 'whatsapp_device') return false;
  const result = await db.query(`UPDATE messages SET message_origin = $2 WHERE id = $1 AND message_origin = 'unknown' RETURNING id`, [messageId, origin]);
  return Boolean(result.rows[0]);
}

async function updateMessageAnalysis(messageId, patch = {}, companyId = null) {
  const numericId = Number(messageId);
  if (!Number.isFinite(numericId)) return null;
  const cleanPatch = patch && typeof patch === 'object' ? patch : {};
  const transcriptionValue =
    typeof cleanPatch.transcription === 'string' && cleanPatch.transcription.trim()
      ? cleanPatch.transcription.trim()
      : null;
  const params = [numericId, JSON.stringify(cleanPatch)];
  let companyClause = '';
  if (companyId) {
    params.push(String(companyId));
    companyClause = ` AND (company_id = $3 OR ($3 IN ('default', '1') AND company_id IN ('default', '1')))`;
  }
  params.push(transcriptionValue);
  const transcriptionParamIdx = params.length;
  const result = await db.query(
    `UPDATE messages
     SET analysis_json = COALESCE(analysis_json, '{}'::jsonb) || $2::jsonb,
         transcription = COALESCE($${transcriptionParamIdx}, transcription)
     WHERE id = $1${companyClause}
     RETURNING *`,
    params
  );
  return result.rows[0] ? mapMessage(result.rows[0]) : null;
}

async function deleteById(messageId, companyId) {
  const result = await db.query(
    `
      DELETE FROM messages
      WHERE id = $1${companyId ? ' AND company_id = $2' : ''}
      RETURNING id
    `,
    companyId ? [messageId, companyId] : [messageId]
  );

  return Boolean(result.rows[0]);
}

module.exports = {
  create,
  createMessage,
  deleteById,
  findByConversationId,
  findById,
  findByWhatsappMessageId,
  getLastMessage,
  getMessagesByConversation,
  getMessagesByPhone,
  listRecentMessages,
  markOrigin,
  updateMessageAnalysis,
};
