'use strict';

/**
 * conversationStateSyncService — Full-base conversation understanding,
 * human-active AI protection, returning-lead continuity hydration,
 * funnel normalization, and recovery campaign generation.
 */

const humanLearning = require('./humanAttendantLearningService');

const TOPIC_RULES = [
  { key: 'churrasqueira', label: 'churrasqueira pré-moldada', regex: /\b(churrasqueira|churras|trio\s+completo|fog[aã]o\s+a\s+lenha)\b/i },
  { key: 'betoneira', label: 'betoneira', regex: /\b(betoneira|misturador)\b/i },
  { key: 'tijolo', label: 'tijolos', regex: /\b(tijolo|tijolos|milheiro|furos?)\b/i },
  { key: 'cimento', label: 'cimento/argamassa', regex: /\b(cimento|argamassa|ac1|ac2|ac3|cp\s*(?:2|3|4|ii|iv))\b/i },
  { key: 'caixa', label: 'caixa d\'água', regex: /\b(caixa\s*d['’]?\s*agua|caixa\s*1000|caixa\s*500|fortlev|reservat[oó]rio)\b/i },
  { key: 'bloco', label: 'blocos', regex: /\b(bloco|blocos|alvenaria)\b/i },
  { key: 'areia_brita', label: 'areia/brita', regex: /\b(areia|brita|caminh[aã]o|m[3³])\b/i },
  { key: 'telha', label: 'telhas', regex: /\b(telha|telhas|fibrocimento)\b/i },
];

function detectIntentFromTexts(combinedText = '') {
  const txt = String(combinedText || '');
  if (/\b(pix|cartao|cartão|fechar|confirmado|dados para entrega|cpf|endereço completo|endereco completo|fechado|vou querer)\b/i.test(txt)) {
    return 'fechamento';
  }
  if (/\b(frete|entrega|entregar|prazo|cep|rua|bairro|retirada|retirar|buscar)\b/i.test(txt)) {
    return 'entrega_frete';
  }
  if (/\b(quanto|preço|preco|valor|orçamento|orcamento|cotação|cotacao|desconto|promoção|promocao|parcela)\b/i.test(txt)) {
    return 'orcamento';
  }
  if (/\b(nota fiscal|nf|garantia|troca|avaria|atraso|chegou|reclama)\b/i.test(txt)) {
    return 'pos_venda';
  }
  if (txt.trim().length <= 35 && /^(ol[aá]|oi+|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem)[!?. ]*$/i.test(txt.trim())) {
    return 'saudacao';
  }
  return 'duvida_produto';
}

function buildOperationalSnapshotFromHistory(messages = [], { now = new Date() } = {}) {
  const list = Array.isArray(messages) ? [...messages] : [];
  list.sort((a, b) => new Date(a.msg_at || a.created_at || a.timestamp || 0) - new Date(b.msg_at || b.created_at || b.timestamp || 0));

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let lastHumanMs = null;
  let lastCustomerMs = null;
  let lastMessageMs = null;

  const recentSnippetParts = [];
  const topicHits = [];
  const allTexts = [];

  for (const m of list) {
    const ts = new Date(m.msg_at || m.created_at || m.timestamp || 0).getTime();
    const validTs = Number.isFinite(ts) && ts > 0;
    const fromMe = Boolean(m.from_me ?? m.fromMe);
    const rawContent = String(m.content || m.text || '').trim();

    if (validTs) {
      if (lastMessageMs === null || ts > lastMessageMs) lastMessageMs = ts;
      if (fromMe && (lastHumanMs === null || ts > lastHumanMs)) lastHumanMs = ts;
      if (!fromMe && (lastCustomerMs === null || ts > lastCustomerMs)) lastCustomerMs = ts;
    }

    if (!rawContent) continue;
    const clean = humanLearning.sanitizePii(rawContent);
    if (!clean) continue;
    allTexts.push(clean);

    for (const rule of TOPIC_RULES) {
      if (rule.regex.test(clean) && !topicHits.includes(rule.label)) {
        topicHits.push(rule.label);
      }
    }
  }

  // Build concise summary prioritizing customer's last 2 meaningful messages + human's last meaningful message
  const customerMsgs = list.filter((m) => !(m.from_me ?? m.fromMe) && String(m.content || m.text || '').trim().length >= 3);
  const humanMsgs = list.filter((m) => Boolean(m.from_me ?? m.fromMe) && String(m.content || m.text || '').trim().length >= 3);

  const lastCustText = customerMsgs.length > 0 ? humanLearning.sanitizePii(customerMsgs[customerMsgs.length - 1].content || customerMsgs[customerMsgs.length - 1].text) : '';
  const lastHumText = humanMsgs.length > 0 ? humanLearning.sanitizePii(humanMsgs[humanMsgs.length - 1].content || humanMsgs[humanMsgs.length - 1].text) : '';

  if (topicHits.length > 0) {
    recentSnippetParts.push(`Interesse: ${topicHits.slice(0, 3).join(', ')}`);
  }
  if (lastCustText) {
    recentSnippetParts.push(`Cliente: "${lastCustText.slice(0, 95)}"`);
  }
  if (lastHumText) {
    recentSnippetParts.push(`Atendente: "${lastHumText.slice(0, 95)}"`);
  }

  const summary = recentSnippetParts.join(' | ').slice(0, 240);
  const combined = allTexts.join(' ');
  const lastIntent = detectIntentFromTexts(combined);

  let suggestedFunnelStage = 'new_lead';
  if (/\b(pix\s+(?:feito|enviado|pago)|comprovante|ficha\s+gerada|pedido\s+confirmado|aguardando\s+entrega)\b/i.test(combined)) {
    suggestedFunnelStage = 'closed';
  } else if (lastIntent === 'fechamento' || /\b(dados para entrega|vai ficar|fechar)\b/i.test(combined)) {
    suggestedFunnelStage = 'negotiation';
  } else if (humanMsgs.length > 0 && (lastIntent === 'orcamento' || lastIntent === 'entrega_frete')) {
    suggestedFunnelStage = 'proposal_sent';
  } else if (customerMsgs.length >= 2 || topicHits.length > 0) {
    suggestedFunnelStage = 'qualifying';
  }

  const hoursSinceLastHuman = lastHumanMs !== null ? (nowMs - lastHumanMs) / 3600000 : null;
  const hoursSinceLastActivity = lastMessageMs !== null ? (nowMs - lastMessageMs) / 3600000 : null;

  let suggestedTemperature = 'cold';
  if (suggestedFunnelStage === 'negotiation' || suggestedFunnelStage === 'closed' || (hoursSinceLastActivity !== null && hoursSinceLastActivity <= 48 && topicHits.length > 0)) {
    suggestedTemperature = 'hot';
  } else if (suggestedFunnelStage === 'proposal_sent' || suggestedFunnelStage === 'qualifying' || (hoursSinceLastActivity !== null && hoursSinceLastActivity <= 24 * 14)) {
    suggestedTemperature = 'warm';
  }

  return {
    lastHumanAt: lastHumanMs ? new Date(lastHumanMs).toISOString() : null,
    lastCustomerAt: lastCustomerMs ? new Date(lastCustomerMs).toISOString() : null,
    lastMessageAt: lastMessageMs ? new Date(lastMessageMs).toISOString() : null,
    hoursSinceLastHuman,
    hoursSinceLastActivity,
    topicHits,
    lastIntent,
    summary,
    suggestedFunnelStage,
    suggestedTemperature,
    customerMsgCount: customerMsgs.length,
    humanMsgCount: humanMsgs.length,
  };
}

function formatFriendlyLeadName(rawName = '') {
  const clean = String(rawName || '').trim();
  if (!clean || /^[\d+\s().-]+$/.test(clean) || /@/.test(clean) || clean.length > 35) return '';
  const first = clean.split(/\s+/)[0];
  return first.length >= 2 ? first : '';
}

function buildPersonalizedRecoveryMessage({ customerName = '', storeName = 'Depósito Vista Alegre', attendantName = 'Camila', snapshot = {} } = {}) {
  const friendlyName = formatFriendlyLeadName(customerName);
  const greeting = friendlyName ? `Oi ${friendlyName}, tudo bem?` : 'Oi, tudo bem?';
  const topics = Array.isArray(snapshot?.topicHits) ? snapshot.topicHits : [];

  if (topics.length > 0) {
    return `${greeting} Aqui é a ${attendantName}, da ${storeName}. Vi que conversamos sobre ${topics.slice(0, 2).join(' e ')} e passei para ver se você ainda precisa de ajuda com o orçamento ou entrega para esta semana!`;
  }
  return `${greeting} Aqui é a ${attendantName}, da ${storeName}. Como faz um tempinho do nosso último contato, passei para saber se precisa de alguma cotação ou entrega rápida — fico à disposição por aqui!`;
}

function classifyConversationOperationalState(
  conv = {},
  messages = [],
  {
    activeHumanWindowHours = 48,
    idleRecoveryWindowHours = 48,
    storeName = 'Depósito Vista Alegre',
    attendantName = 'Camila',
    now = new Date(),
  } = {}
) {
  const snapshot = buildOperationalSnapshotFromHistory(messages, { now });
  const existingStage = String(conv.funnel_stage || conv.funnelStage || '').trim().toLowerCase();
  const existingStatus = String(conv.status || '').trim().toLowerCase();
  const isArchived = Boolean(conv.archived) || existingStatus === 'archived';
  const isClosed = existingStatus === 'closed' || existingStage === 'closed';

  // Fallback to conversation timestamps when message rows weren't fetched or empty
  const convLastMsgMs = conv.last_message_at ? new Date(conv.last_message_at).getTime() : null;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const effectiveHoursSinceActivity = snapshot.hoursSinceLastActivity !== null
    ? snapshot.hoursSinceLastActivity
    : (convLastMsgMs && Number.isFinite(convLastMsgMs) ? (nowMs - convLastMsgMs) / 3600000 : null);

  const isHumanActive = snapshot.hoursSinceLastHuman !== null && snapshot.hoursSinceLastHuman <= activeHumanWindowHours;

  const rawPhone = String(conv.resolved_phone || conv.phone || '').replace(/\D/g, '');
  const hasValidBrPhone = /^55\d{10,11}$/.test(rawPhone) && !Boolean(conv.is_blocked);

  let mode = 'ai_ready';
  let aiEnabled = true;
  let isRecoveryCandidate = false;
  let recoveryMessage = null;

  if (isHumanActive) {
    mode = 'human_active';
    aiEnabled = false;
  } else if (isArchived || isClosed) {
    mode = 'closed_or_archived';
    aiEnabled = false;
  } else {
    mode = 'ai_ready';
    aiEnabled = true;
    const isIdleLongEnough = effectiveHoursSinceActivity === null || effectiveHoursSinceActivity >= idleRecoveryWindowHours;
    if (isIdleLongEnough && hasValidBrPhone) {
      mode = 'recovery_candidate';
      isRecoveryCandidate = true;
      recoveryMessage = buildPersonalizedRecoveryMessage({
        customerName: conv.lead_name || conv.name || '',
        storeName,
        attendantName,
        snapshot,
      });
    }
  }

  return {
    mode,
    aiEnabled,
    isRecoveryCandidate,
    hasValidBrPhone,
    resolvedPhone: hasValidBrPhone ? rawPhone : null,
    recoveryMessage,
    snapshot: {
      ...snapshot,
      hoursSinceLastActivity: effectiveHoursSinceActivity,
    },
  };
}

async function syncAllStoreConversationsAndBuildRecoveryList({
  companyId = 'default',
  storeId = 'store_vista_alegre',
  sessionId = 'main',
  activeHumanWindowHours = 48,
  idleRecoveryWindowHours = 48,
  createRecoveryCampaign = true,
  dbQuery = null,
} = {}) {
  const query = dbQuery || require('../src/infrastructure/config/database').query;
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanSession = String(sessionId || 'main').trim() || 'main';

  const storeRow = storeId
    ? (await query(`SELECT id, name, attendant_name FROM ai_stores WHERE company_id = $1 AND id = $2 LIMIT 1`, [cleanCompany, storeId])).rows[0]
    : null;
  const storeName = storeRow?.name || 'Depósito Vista Alegre';
  const attendantName = storeRow?.attendant_name ? String(storeRow.attendant_name).split(/\s+/)[0] : 'Camila';

  const convRes = await query(
    `SELECT
       c.id, c.company_id, c.session_id, c.lead_id, c.status, c.funnel_stage,
       c.lead_temperature, c.archived, c.ai_enabled, c.summary, c.tags, c.remote_jid, c.last_message_at,
       l.name AS lead_name, l.is_blocked,
       COALESCE(NULLIF(lm.phone, ''), NULLIF(l.phone, ''), '') AS resolved_phone
     FROM conversations c
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN whatsapp_lid_mappings lm ON lm.lid = regexp_replace(COALESCE(c.remote_jid, l.phone, ''), '@.*$', '')
     WHERE c.company_id = $1
       AND ($2::text IS NULL OR c.session_id = $2 OR ($2 = 'main' AND c.session_id IS NULL))
     ORDER BY COALESCE(c.last_message_at, c.updated_at, c.created_at) DESC`,
    [cleanCompany, cleanSession]
  );
  const convRows = convRes.rows || [];

  // Load last 20 messages per conversation in one window-function query
  const msgsByConv = new Map();
  if (convRows.length > 0) {
    const msgRes = await query(
      `SELECT conversation_id, from_me, content, media_type, sender, msg_at FROM (
         SELECT
           m.conversation_id, m.from_me, m.content, m.media_type, m.sender,
           COALESCE(m.timestamp, m.created_at) AS msg_at,
           ROW_NUMBER() OVER (PARTITION BY m.conversation_id ORDER BY COALESCE(m.timestamp, m.created_at) DESC, m.id DESC) AS rn
         FROM messages m
         INNER JOIN conversations c ON c.id = m.conversation_id
         WHERE c.company_id = $1
           AND ($2::text IS NULL OR c.session_id = $2 OR ($2 = 'main' AND c.session_id IS NULL))
       ) ranked
       WHERE rn <= 20
       ORDER BY conversation_id, msg_at ASC`,
      [cleanCompany, cleanSession]
    );
    for (const m of (msgRes.rows || [])) {
      if (!msgsByConv.has(m.conversation_id)) msgsByConv.set(m.conversation_id, []);
      msgsByConv.get(m.conversation_id).push(m);
    }
  }

  const now = new Date();
  let humanActiveDisabledCount = 0;
  let closedOrArchivedDisabledCount = 0;
  let aiEnabledForReturningAndNewCount = 0;
  let hydratedCount = 0;
  const funnelBreakdown = {};
  const recoveryContacts = [];
  const seenRecoveryPhones = new Set();

  const BATCH_SIZE = 50;
  const processConversation = async (conv) => {
    const msgs = msgsByConv.get(conv.id) || [];
    const classified = classifyConversationOperationalState(conv, msgs, {
      activeHumanWindowHours,
      idleRecoveryWindowHours,
      storeName,
      attendantName,
      now,
    });

    if (classified.mode === 'human_active') humanActiveDisabledCount += 1;
    else if (classified.mode === 'closed_or_archived') closedOrArchivedDisabledCount += 1;
    else aiEnabledForReturningAndNewCount += 1;

    const existingStage = String(conv.funnel_stage || '').trim();
    const nextStage = (!existingStage || existingStage === 'new_lead') && classified.snapshot.suggestedFunnelStage !== 'new_lead'
      ? classified.snapshot.suggestedFunnelStage
      : (existingStage || classified.snapshot.suggestedFunnelStage || 'new_lead');

    const nextTemp = String(conv.lead_temperature || '').trim() || classified.snapshot.suggestedTemperature || 'warm';
    funnelBreakdown[nextStage] = (funnelBreakdown[nextStage] || 0) + 1;

    const nextSummary = String(conv.summary || '').trim()
      ? conv.summary
      : (classified.snapshot.summary || null);

    const existingTags = Array.isArray(conv.tags) ? conv.tags.filter(Boolean) : [];
    const tagSet = new Set(existingTags);
    if (classified.isRecoveryCandidate) tagSet.add('recuperacao_lead');
    if (classified.mode === 'human_active') tagSet.add('atendimento_humano_ativo');
    const nextTags = Array.from(tagSet);

    await query(
      `UPDATE conversations
       SET ai_enabled = $2,
           ai_reactivate_at = CASE WHEN $2 THEN NULL ELSE ai_reactivate_at END,
           summary = COALESCE(NULLIF($3, ''), summary),
           funnel_stage = COALESCE(NULLIF($4, ''), funnel_stage),
           lead_temperature = COALESCE(NULLIF($5, ''), lead_temperature),
           lead_intent = COALESCE(NULLIF($6, ''), lead_intent),
           tags = $7,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $8`,
      [
        conv.id,
        classified.aiEnabled,
        nextSummary,
        nextStage,
        nextTemp,
        classified.snapshot.lastIntent,
        nextTags,
        cleanCompany,
      ]
    );

    if (msgs.length > 0 && classified.snapshot.summary) {
      const targetContactId = classified.resolvedPhone || String(conv.remote_jid || '').trim() || `conv_${conv.id}`;
      const targetSession = String(conv.session_id || cleanSession || 'main').trim() || 'main';
      const payloadMetrics = {
        operationalState: {
          companyId: cleanCompany,
          storeId: storeId || null,
          storeName,
          sessionId: targetSession,
          contactId: targetContactId,
          phone: classified.resolvedPhone || targetContactId,
          customerName: conv.lead_name || 'Cliente',
          agentName: attendantName,
          cartItems: [],
          pendingQuestions: [],
          lastIntent: classified.snapshot.lastIntent,
          summary: classified.snapshot.summary,
          topicHits: classified.snapshot.topicHits,
          mode: classified.mode,
          updatedAt: now.toISOString(),
        },
      };
      const recentCompact = msgs.slice(-8).map((m) => ({
        role: m.from_me ? 'assistant' : 'user',
        content: humanLearning.sanitizePii(String(m.content || '')).slice(0, 260),
        timestamp: m.msg_at,
      }));
      try {
        await query(
          `INSERT INTO ai_conversation_memory
             (company_id, session_id, contact_id, phone, name, intent, summary, tags, metrics, messages, last_updated, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, NOW(), NOW(), NOW())
           ON CONFLICT (company_id, session_id, contact_id)
           DO UPDATE SET
             phone = COALESCE(NULLIF(EXCLUDED.phone, ''), ai_conversation_memory.phone),
             name = COALESCE(NULLIF(EXCLUDED.name, ''), ai_conversation_memory.name),
             intent = COALESCE(NULLIF(EXCLUDED.intent, ''), ai_conversation_memory.intent),
             summary = COALESCE(NULLIF(ai_conversation_memory.summary, ''), EXCLUDED.summary),
             tags = EXCLUDED.tags,
             metrics = COALESCE(ai_conversation_memory.metrics, '{}'::jsonb) || EXCLUDED.metrics,
             messages = CASE WHEN jsonb_array_length(COALESCE(ai_conversation_memory.messages, '[]'::jsonb)) = 0 THEN EXCLUDED.messages ELSE ai_conversation_memory.messages END,
             last_updated = NOW(),
             updated_at = NOW()`,
          [
            cleanCompany,
            targetSession,
            targetContactId,
            classified.resolvedPhone || targetContactId,
            conv.lead_name || 'Cliente',
            classified.snapshot.lastIntent,
            classified.snapshot.summary,
            nextTags,
            JSON.stringify(payloadMetrics),
            JSON.stringify(recentCompact),
          ]
        );
        hydratedCount += 1;
      } catch (memErr) {
        console.warn(`[CONV-SYNC] Memory hydrate skip conv=${conv.id}:`, memErr.message);
      }
    }

    if (classified.isRecoveryCandidate && classified.resolvedPhone && !seenRecoveryPhones.has(classified.resolvedPhone)) {
      seenRecoveryPhones.add(classified.resolvedPhone);
      recoveryContacts.push({
        id: conv.id,
        conversationId: conv.id,
        name: conv.lead_name || classified.resolvedPhone,
        phone: classified.resolvedPhone,
        remoteJid: `${classified.resolvedPhone}@s.whatsapp.net`,
        funnelStage: nextStage,
        temperature: nextTemp,
        lastTopic: classified.snapshot.topicHits.join(', ') || classified.snapshot.lastIntent,
        summary: nextSummary || '',
        customMessage: classified.recoveryMessage,
      });
    }
  };

  for (let idx = 0; idx < convRows.length; idx += BATCH_SIZE) {
    await Promise.all(convRows.slice(idx, idx + BATCH_SIZE).map((row) => processConversation(row)));
  }

  let campaignId = null;
  let campaignStatus = null;
  if (createRecoveryCampaign && recoveryContacts.length > 0) {
    campaignId = `cmp-recuperacao-leads-${storeId || cleanSession}`;
    campaignStatus = 'paused';
    const fallbackTemplate = [
      {
        id: 'msg-recuperacao-lead-camila-1',
        type: 'text',
        ptt: false,
        content: `Oi {{nome}}, tudo bem? Aqui é a ${attendantName}, da ${storeName}! Passando para saber se ainda precisa de orçamento ou entrega rápida para esta semana. Posso te passar as condições atualizadas?`,
        delaySeconds: 4,
      },
    ];
    const campaignSettings = {
      sessionId: cleanSession,
      storeId: storeId || null,
      attendantName,
      cadenceMode: 'safe',
      intervalSeconds: 90,
      randomDelayMin: 75000,
      randomDelayMax: 135000,
      pauseEvery: 8,
      pauseSeconds: 150,
      typingDelaySeconds: 7,
      activateAiOnReply: true,
      autoFunnelRecovery: true,
    };
    const campTags = ['recuperacao_leads', 'camila_ativa', 'leads_sem_chamado'];

    await query(
      `INSERT INTO campaigns (id, company_id, name, status, selected_contacts, messages, settings, queue, tags, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, '[]'::jsonb, $8, NOW(), NOW())
       ON CONFLICT (id)
       DO UPDATE SET
         name = EXCLUDED.name,
         selected_contacts = EXCLUDED.selected_contacts,
         messages = EXCLUDED.messages,
         settings = EXCLUDED.settings,
         tags = EXCLUDED.tags,
         updated_at = NOW()`,
      [
        campaignId,
        cleanCompany,
        `Lista de Disparo — Recuperação de Leads Parados (${attendantName})`,
        campaignStatus,
        JSON.stringify(recoveryContacts),
        JSON.stringify(fallbackTemplate),
        JSON.stringify(campaignSettings),
        campTags,
      ]
    );
  }

  return {
    ok: true,
    companyId: cleanCompany,
    storeId,
    sessionId: cleanSession,
    totalConversations: convRows.length,
    hydratedCount,
    humanActiveDisabledCount,
    closedOrArchivedDisabledCount,
    aiEnabledForReturningAndNewCount,
    recoveryCandidatesCount: recoveryContacts.length,
    campaignId,
    campaignStatus,
    funnelBreakdown,
  };
}

module.exports = {
  buildOperationalSnapshotFromHistory,
  buildPersonalizedRecoveryMessage,
  classifyConversationOperationalState,
  syncAllStoreConversationsAndBuildRecoveryList,
};
