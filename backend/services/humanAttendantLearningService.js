'use strict';

/**
 * humanAttendantLearningService — Store-scoped mining of real human WhatsApp conversations.
 * Extracts communication style, multi-day continuity habits, problem-resolution playbooks,
 * and commercial policies from up to 2,000 conversations per store without leaking customer PII.
 */

const HUMAN_LEARNING_START = '<!-- HUMAN_LEARNING_START -->';
const HUMAN_LEARNING_END = '<!-- HUMAN_LEARNING_END -->';

const CATEGORY_DEFS = [
  { key: 'frete_entrega', label: 'Frete & Entrega', regex: /\b(frete|entrega|entregar|caminhao|caminhão|carreto|rota|bairro|regiao|região|cep|endereco|endereço)\b/i },
  { key: 'retirada', label: 'Retirada na Loja', regex: /\b(retira|retirar|retirada|buscar|pegar\s+na\s+loja|balcao|balcão)\b/i },
  { key: 'pagamento', label: 'Pagamento & Condições', regex: /\b(pix|cartao|cartão|credito|crédito|debito|débito|dinheiro|parcela|parcelamento|maquininha|entrega|sinal|boleto)\b/i },
  { key: 'prazo', label: 'Prazos & Agendamento', regex: /\b(prazo|amanha|amanhã|hoje|horario|horário|dias?\s+uteis|úteis|sabado|sábado|previsao|previsão|manhã|tarde)\b/i },
  { key: 'negociacao', label: 'Negociação & Desconto', regex: /\b(desconto|promocao|promoção|promo|a\s+vista|à\s+vista|melhor\s+preco|preço|negociar|abaixa|oferta)\b/i },
  { key: 'garantia_nf', label: 'Nota Fiscal & Garantia', regex: /\b(nota\s+fiscal|nf-?e|nf|garantia|qualidade|primeira\s+linha|troc[ao]|avaria)\b/i },
  { key: 'estoque_ficha', label: 'Estoque & Dados do Pedido', regex: /\b(estoque|tem\s+pronta|disponivel|disponível|confirmar|dados|ficha|nome\s+completo|referencia|referência|cpf)\b/i },
];

function sanitizePii(rawText = '') {
  let text = String(rawText || '');
  if (!text) return '';
  text = text.replace(/\n?\[(?:META|⚡ Resposta Rápida[^\]]*)\][\s\S]*$/gi, '');
  // CPF / CNPJ
  text = text.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF]');
  text = text.replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[CNPJ]');
  // Emails
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  // Phone numbers (Brazilian mobile/landline patterns)
  text = text.replace(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?\d{4,5}[-\s]?\d{4}\b/g, '[TELEFONE]');
  // Street house numbers ("Rua X, 123" or "nº 45")
  text = text.replace(/(\b(?:Rua|Av\.?|Avenida|Travessa|Alameda|Estrada|Rodovia)\s+[A-Za-zÀ-ÿ0-9\s.'-]{3,40}?)(?:,?\s*(?:n[º°o\.]*|num)?\s*\d{1,5}[A-Za-z]?)\b/gi, '$1, [Nº]');
  return text.replace(/\s+/g, ' ').trim();
}

function isAutomatedBotMessage(msg = {}) {
  const content = String(msg.content || msg.text || '');
  const sender = String(msg.sender || '').toLowerCase();
  if (sender === 'bot' || sender === 'ai' || sender === 'camila_ai') return true;
  if (/\[⚡ Resposta Rápida Acionada/i.test(content)) return true;
  return false;
}

function extractEmojiCount(text = '') {
  const matches = String(text || '').match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu);
  return matches ? matches.length : 0;
}

function detectGreetingStyle(text = '') {
  const clean = String(text || '').trim().toLowerCase();
  if (/^ol[aá]\b/.test(clean)) return 'Olá';
  if (/^oi+\b/.test(clean)) return 'Oi';
  if (/^bom\s+dia\b/.test(clean)) return 'Bom dia';
  if (/^boa\s+tarde\b/.test(clean)) return 'Boa tarde';
  if (/^boa\s+noite\b/.test(clean)) return 'Boa noite';
  if (/^tudo\s+bem\b/.test(clean)) return 'Tudo bem';
  return null;
}

function normalizePhraseSignature(text = '') {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]+\]/g, '')
    .replace(/\d+/g, '#')
    .replace(/[^a-z#\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function median(numbers = []) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function mineHumanConversationPatterns(conversationsWithMessages = []) {
  const list = Array.isArray(conversationsWithMessages) ? conversationsWithMessages : [];
  let totalMessages = 0;
  let totalHumanMessages = 0;
  let totalCustomerMessages = 0;
  let multiDayConversations = 0;
  let multiDayFollowups = 0;
  let humanMessagesWithEmoji = 0;

  const humanWordCounts = [];
  const greetingCounts = new Map();
  const phraseBuckets = new Map();
  const categoryExamples = new Map(CATEGORY_DEFS.map((c) => [c.key, []]));
  const multiDayReengagementExamples = [];

  for (const conv of list) {
    const msgs = Array.isArray(conv?.messages) ? conv.messages : [];
    if (msgs.length === 0) continue;

    const sorted = [...msgs].sort((a, b) => new Date(a.created_at || a.timestamp || 0) - new Date(b.created_at || b.timestamp || 0));
    const firstTs = new Date(sorted[0].created_at || sorted[0].timestamp || 0).getTime();
    const lastTs = new Date(sorted[sorted.length - 1].created_at || sorted[sorted.length - 1].timestamp || 0).getTime();
    const spanHours = Number.isFinite(firstTs) && Number.isFinite(lastTs) ? (lastTs - firstTs) / 3600000 : 0;
    const isMultiDay = spanHours >= 24;
    if (isMultiDay) multiDayConversations += 1;

    let prevMsgTs = firstTs;
    let lastHumanTs = 0;
    let customerResumedAfterLongGap = false;
    for (let i = 0; i < sorted.length; i += 1) {
      const m = sorted[i];
      totalMessages += 1;
      const rawText = String(m.content || m.text || '').trim();
      const fromMe = Boolean(m.from_me ?? m.fromMe);
      const msgTs = new Date(m.created_at || m.timestamp || prevMsgTs).getTime() || prevMsgTs;
      if (!fromMe) {
        totalCustomerMessages += 1;
        if (lastHumanTs > 0 && ((msgTs - lastHumanTs) / 3600000) >= 18) {
          customerResumedAfterLongGap = true;
        }
        prevMsgTs = msgTs;
        continue;
      }
      if (isAutomatedBotMessage(m) || !rawText || rawText.length < 3) continue;

      totalHumanMessages += 1;
      const sanitized = sanitizePii(rawText);
      const words = sanitized.split(/\s+/).filter(Boolean);
      if (words.length > 0 && words.length <= 120) {
        humanWordCounts.push(words.length);
      }
      if (extractEmojiCount(sanitized) > 0) {
        humanMessagesWithEmoji += 1;
      }

      const greeting = detectGreetingStyle(sanitized);
      if (greeting) {
        greetingCounts.set(greeting, (greetingCounts.get(greeting) || 0) + 1);
      }

      const gapHours = (msgTs - prevMsgTs) / 3600000;
      const humanGapHours = lastHumanTs > 0 ? (msgTs - lastHumanTs) / 3600000 : 0;
      prevMsgTs = msgTs;
      lastHumanTs = msgTs;

      if (isMultiDay && (customerResumedAfterLongGap || gapHours >= 18 || humanGapHours >= 18) && sanitized.length >= 12 && sanitized.length <= 180) {
        multiDayFollowups += 1;
        customerResumedAfterLongGap = false;
        if (multiDayReengagementExamples.length < 5 && !/\[TELEFONE\]|\[CPF\]/.test(sanitized)) {
          multiDayReengagementExamples.push(sanitized);
        }
      } else {
        customerResumedAfterLongGap = false;
      }

      // Count reusable human sentences / problem-solving patterns
      const sig = normalizePhraseSignature(sanitized);
      if (sig.length >= 15 && sig.length <= 120 && !/^(\[|\d)/.test(sanitized)) {
        const bucket = phraseBuckets.get(sig) || { count: 0, sample: sanitized };
        bucket.count += 1;
        if (sanitized.length < bucket.sample.length && sanitized.length >= 15) {
          bucket.sample = sanitized;
        }
        phraseBuckets.set(sig, bucket);
      }

      // Inspect customer question + human answer pair for problem-resolution categories
      const prevCustomer = i > 0 && !(sorted[i - 1].from_me ?? sorted[i - 1].fromMe)
        ? sanitizePii(sorted[i - 1].content || sorted[i - 1].text || '')
        : '';
      const combinedPair = `${prevCustomer} ${sanitized}`;
      for (const cat of CATEGORY_DEFS) {
        if (cat.regex.test(combinedPair)) {
          const arr = categoryExamples.get(cat.key);
          if (arr.length < 4 && sanitized.length >= 18 && sanitized.length <= 180 && !arr.some((x) => x.reply === sanitized)) {
            arr.push({
              question: prevCustomer ? prevCustomer.slice(0, 90) : null,
              reply: sanitized,
            });
          }
        }
      }
    }
  }

  const topGreetings = Array.from(greetingCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([label, count]) => ({ label, count }));

  const topHumanPhrases = Array.from(phraseBuckets.values())
    .filter((b) => b.count >= 2 && b.sample.length <= 140)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const categoryPlaybooks = CATEGORY_DEFS.map((cat) => ({
    key: cat.key,
    label: cat.label,
    examples: categoryExamples.get(cat.key) || [],
  })).filter((c) => c.examples.length > 0);

  return {
    conversationsAnalyzed: list.length,
    totalMessages,
    totalHumanMessages,
    totalCustomerMessages,
    multiDayConversations,
    multiDayFollowups,
    medianHumanWords: median(humanWordCounts) || 14,
    emojiRatePct: totalHumanMessages > 0 ? Math.round((humanMessagesWithEmoji / totalHumanMessages) * 100) : 0,
    topGreetings,
    topHumanPhrases,
    multiDayReengagementExamples,
    categoryPlaybooks,
    minedAt: new Date().toISOString(),
  };
}

function buildHumanPlaybookBlock(report, { storeName = 'Loja', attendantName = 'Atendente' } = {}) {
  const r = report || {};
  const greetingText = Array.isArray(r.topGreetings) && r.topGreetings.length > 0
    ? r.topGreetings.map((g) => g.label).join(', ')
    : 'Olá, Bom dia, Boa tarde';

  const lines = [
    HUMAN_LEARNING_START,
    `### [APRENDIZADO REAL DO ATENDIMENTO HUMANO — ${String(storeName).toUpperCase()}]`,
    `Base analisada: ${r.conversationsAnalyzed || 0} conversas (${r.totalHumanMessages || 0} respostas humanas, ${r.multiDayConversations || 0} atendimentos multi-dia).`,
    `Estilo real para ${attendantName}:`,
    `- HUMANIZAÇÃO E RITMO: Responda de forma natural, acolhedora e objetiva (média real da equipe: ~${r.medianHumanWords || 14} palavras/mensagem). Saudações mais usadas: ${greetingText}.`,
    `- CONTINUIDADE EM VÁRIOS DIAS: Em conversas retomadas após horas ou no dia seguinte, NUNCA reinicie do zero nem pergunte tudo de novo; resgate o último item/etapa e avance direto no fechamento.`,
    '- TRATATIVA DE PROBLEMAS REAIS: Quando houver dúvida de prazo, pagamento na entrega, diferença de medida ou frete, responda com transparência, resolva em 1-2 frases e conduza para a próxima ação clara.',
  ];

  if (Array.isArray(r.multiDayReengagementExamples) && r.multiDayReengagementExamples.length > 0) {
    lines.push('- Exemplos reais de retomada multi-dia:');
    for (const ex of r.multiDayReengagementExamples.slice(0, 2)) {
      lines.push(`  • "${ex.slice(0, 120)}"`);
    }
  }

  if (Array.isArray(r.categoryPlaybooks) && r.categoryPlaybooks.length > 0) {
    lines.push('- Padrões reais por assunto (adaptar sem copiar dados pessoais):');
    for (const cat of r.categoryPlaybooks.slice(0, 5)) {
      const sample = cat.examples[0]?.reply || '';
      if (sample) {
        lines.push(`  • ${cat.label}: "${sample.slice(0, 130)}"`);
      }
    }
  }

  lines.push(HUMAN_LEARNING_END);
  return lines.join('\n');
}

function upsertDelimitedBlock(baseText = '', block = '') {
  const existing = String(baseText || '').trim();
  const cleanBlock = String(block || '').trim();
  if (!cleanBlock) return existing;
  const escapedStart = HUMAN_LEARNING_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = HUMAN_LEARNING_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRegex = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`, 'g');
  if (blockRegex.test(existing)) {
    return existing.replace(blockRegex, cleanBlock).trim();
  }
  return existing ? `${existing}\n\n${cleanBlock}` : cleanBlock;
}

async function analyzeAndAbsorbStoreHumanConversations({
  companyId = 'default',
  storeId = 'store_vista_alegre',
  sessionId = 'main',
  attendantId = 'attendant_camila_default',
  limitConversations = 2000,
  activateAttendant = false,
  dbQuery = null,
} = {}) {
  const query = dbQuery || require('../src/infrastructure/config/database').query;
  const safeLimit = Math.min(Math.max(10, Number(limitConversations) || 2000), 3000);

  const convRes = await query(
    `SELECT c.id, c.session_id, c.status, c.funnel_stage, c.last_message_at, c.created_at
     FROM conversations c
     WHERE c.company_id = $1 AND ($2::text IS NULL OR c.session_id = $2)
     ORDER BY COALESCE(c.last_message_at, c.updated_at, c.created_at) DESC
     LIMIT $3`,
    [companyId, sessionId || null, safeLimit]
  );

  const convRows = convRes.rows || [];
  const convIds = convRows.map((c) => c.id).filter(Boolean);

  const msgsByConv = new Map();
  if (convIds.length > 0) {
    const chunkSize = 400;
    for (let i = 0; i < convIds.length; i += chunkSize) {
      const batchIds = convIds.slice(i, i + chunkSize);
      const msgRes = await query(
        `SELECT conversation_id, from_me, content, media_type, sender, created_at
         FROM messages
         WHERE company_id = $1 AND conversation_id = ANY($2)
         ORDER BY created_at ASC`,
        [companyId, batchIds]
      );
      for (const m of (msgRes.rows || [])) {
        if (!msgsByConv.has(m.conversation_id)) msgsByConv.set(m.conversation_id, []);
        msgsByConv.get(m.conversation_id).push(m);
      }
    }
  }

  const hydratedConvs = convRows.map((c) => ({
    ...c,
    messages: msgsByConv.get(c.id) || [],
  }));

  const storeRow = storeId
    ? (await query(`SELECT id, name, attendant_name, knowledge FROM ai_stores WHERE company_id = $1 AND id = $2 LIMIT 1`, [companyId, storeId])).rows[0]
    : null;
  const attRow = attendantId
    ? (await query(`SELECT id, name, key, prompt, status, active FROM digital_attendants WHERE company_id = $1 AND id = $2 LIMIT 1`, [companyId, attendantId])).rows[0]
    : null;

  const storeName = storeRow?.name || 'Loja';
  const attendantName = attRow?.name || storeRow?.attendant_name || 'Camila';

  const report = mineHumanConversationPatterns(hydratedConvs);
  const block = buildHumanPlaybookBlock(report, { storeName, attendantName });

  // 1. Persist idempotently in ai_stores.knowledge
  if (storeRow) {
    const nextKnowledge = upsertDelimitedBlock(storeRow.knowledge || '', block);
    await query(
      `UPDATE ai_stores SET knowledge = $3 WHERE company_id = $1 AND id = $2`,
      [companyId, storeRow.id, nextKnowledge]
    );
  }

  // 2. Persist idempotently in digital_attendants.prompt (+ activate if requested)
  if (attRow) {
    const nextPrompt = upsertDelimitedBlock(attRow.prompt || '', block);
    if (activateAttendant) {
      await query(
        `UPDATE digital_attendants SET prompt = $3, active = true, status = 'active', updated_at = NOW() WHERE company_id = $1 AND id = $2`,
        [companyId, attRow.id, nextPrompt]
      );
    } else {
      await query(
        `UPDATE digital_attendants SET prompt = $3, updated_at = NOW() WHERE company_id = $1 AND id = $2`,
        [companyId, attRow.id, nextPrompt]
      );
    }
  }

  // 3. Persist summary into ai_memory_long for evolutionary recall
  try {
    const playbookChatId = `__store_playbook:${storeId || sessionId || 'default'}`;
    await query(
      `DELETE FROM ai_memory_long WHERE company_id = $1 AND category = 'human_attendant_learning' AND source = $2`,
      [companyId, `human_miner:${storeId || sessionId || 'default'}`]
    );
    await query(
      `INSERT INTO ai_memory_long (chat_id, company_id, session_id, category, content, confidence, source, created_at, updated_at)
       VALUES ($1, $2, $3, 'human_attendant_learning', $4, 0.95, $5, NOW(), NOW())`,
      [playbookChatId, companyId, sessionId || 'main', block.slice(0, 3500), `human_miner:${storeId || sessionId || 'default'}`]
    );
  } catch (memErr) {
    console.warn('[HUMAN-LEARNING] ai_memory_long persistence note:', memErr.message);
  }

  // 4. Activate attendant on connection & global AI toggle if requested
  let activation = { activated: false };
  if (activateAttendant) {
    if (sessionId && attendantId) {
      await query(
        `INSERT INTO connection_attendant_assignments (id, company_id, store_id, session_id, attendant_id, is_primary, ai_active, created_at, updated_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, true, true, NOW(), NOW())
         ON CONFLICT DO NOTHING`,
        [companyId, storeId || 'store_vista_alegre', sessionId, attendantId]
      ).catch(() => {});
      await query(
        `UPDATE connection_attendant_assignments
         SET ai_active = true, is_primary = true, updated_at = NOW()
         WHERE company_id = $1 AND session_id = $2 AND ($3::text IS NULL OR attendant_id = $3)`,
        [companyId, sessionId, attendantId || null]
      );
    }

    try {
      const systemSettingsRepository = require('../src/data/repositories/systemSettingsRepository');
      const existingAgentsSetting = await systemSettingsRepository.getSetting(`ai_agents_config_v2:${companyId}`);
      if (existingAgentsSetting?.value) {
        const list = JSON.parse(existingAgentsSetting.value);
        if (Array.isArray(list)) {
          let changed = false;
          for (const ag of list) {
            if (
              ag &&
              ((attRow?.key && ag.key === attRow.key) ||
                (attendantName && String(ag.name || '').toLowerCase() === attendantName.toLowerCase()))
            ) {
              ag.active = true;
              ag.status = 'active';
              ag.memory = upsertDelimitedBlock(ag.memory || '', block);
              ag.updatedAt = new Date().toISOString();
              changed = true;
            }
          }
          if (changed) {
            await systemSettingsRepository.setSetting(`ai_agents_config_v2:${companyId}`, JSON.stringify(list));
          }
        }
      }
    } catch (syncErr) {
      console.warn('[HUMAN-LEARNING] ai_agents_config_v2 sync note:', syncErr.message);
    }

    try {
      const aiToggle = require('../src/infrastructure/config/aiToggle');
      if (typeof aiToggle.setAIEnabled === 'function') {
        await aiToggle.setAIEnabled(true, companyId);
      }
      if (typeof aiToggle.setAutomationScope === 'function') {
        await aiToggle.setAutomationScope({ mode: 'all', sessionId: null, phones: [] }, companyId);
      }
    } catch (toggleErr) {
      console.warn('[HUMAN-LEARNING] aiToggle activation note:', toggleErr.message);
    }

    activation = { activated: true, companyId, sessionId, attendantId, storeId };
  }

  return {
    ok: true,
    companyId,
    storeId,
    sessionId,
    attendantId,
    attendantName,
    report,
    playbookChars: block.length,
    activation,
  };
}

module.exports = {
  HUMAN_LEARNING_START,
  HUMAN_LEARNING_END,
  sanitizePii,
  mineHumanConversationPatterns,
  buildHumanPlaybookBlock,
  upsertDelimitedBlock,
  analyzeAndAbsorbStoreHumanConversations,
};
