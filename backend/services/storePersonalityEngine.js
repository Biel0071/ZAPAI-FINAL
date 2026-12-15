'use strict';

const { query } = require('../src/infrastructure/config/database');
const { extractTopics } = require('./agentMemoryGraphService');

const DNA_CACHE_TTL_MS = 120 * 1000;
const dnaCache = new Map();
const greetingRotationByScope = new Map();

function normalizeScopeKey(value, fallback = 'default') {
  const clean = String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-');
  return clean || fallback;
}

function getBrazilPeriodGreeting(now = new Date()) {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      hour12: false,
    }).format(now);
    const hour = Number(hourStr);
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  } catch (_) {
    const utcHour = (now.getUTCHours() + 21) % 24;
    if (utcHour >= 5 && utcHour < 12) return 'Bom dia';
    if (utcHour >= 12 && utcHour < 18) return 'Boa tarde';
    return 'Boa noite';
  }
}

function normalizeHistoryEntries(history = []) {
  if (!Array.isArray(history)) return [];
  return history
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const isAssistant =
        entry.role === 'assistant' ||
        entry.role === 'bot' ||
        entry.role === 'system' ||
        entry.from === 'agent' ||
        entry.from === 'bot' ||
        Boolean(entry.fromMe || entry.from_me);
      const content = String(entry.content ?? entry.text ?? '').trim();
      if (!content) return null;
      return { role: isAssistant ? 'assistant' : 'user', content };
    })
    .filter(Boolean);
}

/**
 * Tracks exact conversation stage, unanswered burst fragments,
 * last pending question from the assistant, and already-settled customer facts.
 */
function analyzeConversationContinuity({ message = '', history = [], catalogPricing = null, contact = {} } = {}) {
  const normalizedHistory = normalizeHistoryEntries(history);
  const assistantMessages = normalizedHistory.filter((h) => h.role === 'assistant');
  const userMessages = normalizedHistory.filter((h) => h.role === 'user');
  const alreadyGreeted = assistantMessages.length > 0;

  const rawLines = String(message || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const burstLinesCount = Math.max(1, rawLines.length);

  const combinedConversationText = [
    ...userMessages.map((u) => u.content),
    String(message || ''),
  ]
    .join(' ')
    .toLowerCase();
  const currentLow = String(message || '').toLowerCase();

  let stageId = 'abertura';
  let stageLabel = 'Abertura';

  const hasClosingWords = /\b(fechar|fechamento|confirmo|confirmar|pode\s+mandar\s+o\s+pix|vou\s+querer|finalizar|fechado)\b/i.test(currentLow);
  const hasLogisticsOrPayment = /\b(frete|entrega|entregam|retira|retirada|cep|rua|bairro|pix|cartao|cartão|parcel|pagamento)\b/i.test(currentLow);
  const hasCatalogMatched = Array.isArray(catalogPricing?.matchedItems) && catalogPricing.matchedItems.length > 0;
  const hasAmbiguous = Array.isArray(catalogPricing?.ambiguousMatches) && catalogPricing.ambiguousMatches.length > 0;
  const hasCarryOver = Array.isArray(catalogPricing?.carryOverItems) && catalogPricing.carryOverItems.length > 0;

  if (hasClosingWords || (hasCarryOver && /\b(cep|rua|bairro|pagamento|pix)\b/i.test(currentLow))) {
    stageId = 'fechamento';
    stageLabel = 'Fechamento';
  } else if (hasLogisticsOrPayment && (hasCatalogMatched || hasCarryOver || userMessages.length > 0)) {
    stageId = 'logistica_pagamento';
    stageLabel = 'Entrega & Pagamento';
  } else if (hasCatalogMatched || /\b(quanto\s+custa|quanto\s+fica|valor|preco|preço|orcamento|orçamento)\b/i.test(combinedConversationText)) {
    stageId = 'cotacao';
    stageLabel = 'Cotação';
  } else if (hasAmbiguous || /\b(tem\s+|voces\s+tem|vocês\s+têm|vcs\s+tem|quero|queria|preciso|trabalham)\b/i.test(combinedConversationText)) {
    stageId = 'descoberta';
    stageLabel = 'Descoberta';
  }

  let lastAssistantQuestion = '';
  if (assistantMessages.length > 0) {
    const lastReply = assistantMessages[assistantMessages.length - 1].content;
    const qSentences = lastReply.match(/[^.!?\n]+\?/g) || [];
    if (qSentences.length > 0) {
      lastAssistantQuestion = qSentences[qSentences.length - 1].trim().slice(0, 110);
    }
  }

  const settledFacts = [];
  if (hasCarryOver) {
    const itemsList = catalogPricing.carryOverItems.map((it) => `${it.quantity}x ${it.name}`).join(', ');
    settledFacts.push(`Carrinho anterior: ${itemsList}`);
  }
  if (/\b(retira|retirar|buscar\s+na\s+loja)\b/i.test(combinedConversationText)) {
    settledFacts.push('Preferência: retirada na loja');
  } else if (/\b(entrega|entregar)\b/i.test(combinedConversationText)) {
    settledFacts.push('Preferência: entrega');
  }
  if (/\bpix\b/i.test(combinedConversationText)) {
    settledFacts.push('Pagamento: Pix');
  } else if (/\bcart[aã]o\b/i.test(combinedConversationText)) {
    settledFacts.push('Pagamento: Cartão');
  }
  if (contact?.neighborhood) {
    settledFacts.push(`Bairro: ${contact.neighborhood}`);
  }

  return {
    stageId,
    stageLabel,
    alreadyGreeted,
    assistantTurnsCount: assistantMessages.length,
    userTurnsCount: userMessages.length,
    burstLinesCount,
    lastAssistantQuestion,
    settledFacts,
  };
}

/**
 * Classifies customer communication profile to adapt cadence and depth per customer
 * while preserving the store's core standard.
 */
function analyzeCustomerProfile({ message = '', history = [] } = {}) {
  const normalizedHistory = normalizeHistoryEntries(history);
  const allUserTexts = [
    ...normalizedHistory.filter((h) => h.role === 'user').map((h) => h.content),
    String(message || ''),
  ].filter(Boolean);

  const lines = allUserTexts
    .join('\n')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const wordCounts = lines.map((line) => line.split(/\s+/).filter(Boolean).length);
  const avgWords = wordCounts.length > 0
    ? wordCounts.reduce((acc, n) => acc + n, 0) / wordCounts.length
    : 5;

  const fullText = allUserTexts.join(' ').toLowerCase();

  if (/\b(urgente|hoje|agora|rapido|rápido|pra\s+ja|pra\s+já|imediato)\b/i.test(fullText)) {
    return {
      styleId: 'urgente_decidido',
      styleLabel: 'Urgente / Decidido',
      directive: 'Cliente com urgência/decidido: priorize resposta direta, confirmação rápida e próximo passo imediato de fechamento.',
    };
  }

  if (/\b(gostaria|por\s+gentileza|poderia|diferenca|diferença|como\s+funciona|especifica|medida|detalhe|qual\s+melhor)\b/i.test(fullText) || avgWords >= 11) {
    return {
      styleId: 'consultivo_detalhado',
      styleLabel: 'Detalhista / Consultivo',
      directive: 'Cliente detalhista: explique diferenças, opções e condições com clareza didática antes de conduzir ao fechamento.',
    };
  }

  if (/\b(vc|vcs|blz|beleza|opa|vlw|show|top|tmj|cara|mano|amiga)\b/i.test(fullText) || /[\u{1F300}-\u{1F9FF}]/u.test(fullText)) {
    return {
      styleId: 'informal_leve',
      styleLabel: 'Informal / Amigável',
      directive: 'Cliente informal/amigável: use tom leve, natural e próximo, mantendo o padrão profissional da loja.',
    };
  }

  if (avgWords <= 5.5 || lines.length >= 2) {
    return {
      styleId: 'direto_objetivo',
      styleLabel: 'Direto / Objetivo',
      directive: 'Cliente direto e objetivo: responda sem rodeios com valores e opções claras no padrão da loja.',
    };
  }

  return {
    styleId: 'cordial_padrao',
    styleLabel: 'Cordial / Equilibrado',
    directive: 'Cliente cordial: mantenha atendimento caloroso, claro e natural dentro do padrão oficial da loja.',
  };
}

/**
 * Selects varied natural openings per time-of-day and strictly prohibits repeating
 * greetings once the conversation is already underway.
 */
function selectGreetingVariation({
  message = '',
  alreadyGreeted = false,
  now = new Date(),
  scopeKey = 'default',
  lastGreetingIdx = null,
} = {}) {
  if (alreadyGreeted) {
    return {
      shouldGreet: false,
      suggestedOpening: null,
      chosenIndex: lastGreetingIdx,
      directive: 'NÃO repita saudação (proibido iniciar com Oi/Olá/Bom dia/Aqui é... novamente); dê continuidade direta ao assunto atual.',
    };
  }

  const low = String(message || '').toLowerCase();
  let periodGreeting = getBrazilPeriodGreeting(now);
  if (/\bbom\s+dia\b/i.test(low)) periodGreeting = 'Bom dia';
  else if (/\bboa\s+tarde\b/i.test(low)) periodGreeting = 'Boa tarde';
  else if (/\bboa\s+noite\b/i.test(low)) periodGreeting = 'Boa noite';

  const templates = [
    `${periodGreeting}! Tudo bem?`,
    `Oi, ${periodGreeting.toLowerCase()}!`,
    `Olá! ${periodGreeting}, como posso ajudar?`,
    `Oi! Tudo certo por aí?`,
    `${periodGreeting}! Em que posso te ajudar hoje?`,
    `Olá, ${periodGreeting.toLowerCase()}! Tudo bem?`,
    `Oi, tudo bem? ${periodGreeting}!`,
    `${periodGreeting}! Seja bem-vindo(a), como posso ajudar?`,
  ];

  const prevStored = greetingRotationByScope.get(scopeKey);
  const prevIdx = Number.isInteger(prevStored) ? prevStored : (Number.isInteger(lastGreetingIdx) ? lastGreetingIdx : -1);
  const nextIdx = (prevIdx + 1) % templates.length;
  greetingRotationByScope.set(scopeKey, nextIdx);

  const suggestedOpening = templates[nextIdx];
  const nonGreetingBody = low
    .replace(/\b(oi+|ol[aá]+|opa|e\s+ai|e\s+a[ií]|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem\??|tudo\s+certo\??)\b/gi, '')
    .trim();
  const hasQuestionOrProduct = nonGreetingBody.length >= 3;

  return {
    shouldGreet: true,
    suggestedOpening,
    chosenIndex: nextIdx,
    directive: hasQuestionOrProduct
      ? `Faça uma saudação curta e natural (ex.: "${suggestedOpening}") e responda imediatamente tudo o que o cliente perguntou na mesma resposta.`
      : `Varie a abertura de forma natural usando algo como "${suggestedOpening}" (evite repetir sempre a mesma frase engessada).`,
  };
}

async function recallStorePersonalityDNA({ companyId = 'default', storeId = null, agentKey = 'default' } = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const scopeKey = normalizeScopeKey(storeId || agentKey || 'default');
  const nodeKey = `store_personality_dna:${scopeKey}`;
  const cacheKey = `${cleanCompany}:${nodeKey}`;

  const cached = dnaCache.get(cacheKey);
  if (cached && (Date.now() - cached.fetchedAt) < DNA_CACHE_TTL_MS) {
    return cached.dna;
  }

  const fallbackDna = {
    scopeKey,
    nodeKey,
    interactionsCount: 0,
    stylesCount: {},
    topicsCount: {},
    burstInteractionsCount: 0,
    lastGreetingIdx: null,
    summaryLine: '',
  };

  try {
    const res = await query(
      `SELECT properties
       FROM agent_memory_nodes
       WHERE company_id = $1 AND agent_key = '_system_' AND node_key = $2
       LIMIT 1`,
      [cleanCompany, nodeKey]
    );
    const props = res.rows?.[0]?.properties;
    if (props && typeof props === 'object') {
      const dna = {
        scopeKey,
        nodeKey,
        interactionsCount: Number(props.interactionsCount || 0),
        stylesCount: props.stylesCount && typeof props.stylesCount === 'object' ? props.stylesCount : {},
        topicsCount: props.topicsCount && typeof props.topicsCount === 'object' ? props.topicsCount : {},
        burstInteractionsCount: Number(props.burstInteractionsCount || 0),
        lastGreetingIdx: Number.isInteger(props.lastGreetingIdx) ? props.lastGreetingIdx : null,
        summaryLine: buildDnaSummaryLine(props),
      };
      dnaCache.set(cacheKey, { fetchedAt: Date.now(), dna });
      return dna;
    }
  } catch (_) {}

  dnaCache.set(cacheKey, { fetchedAt: Date.now(), dna: fallbackDna });
  return fallbackDna;
}

function buildDnaSummaryLine(props = {}) {
  const total = Number(props.interactionsCount || 0);
  if (total <= 0) return '';
  const styleLabels = {
    direto_objetivo: 'direto/objetivo',
    urgente_decidido: 'ágil/decidido',
    consultivo_detalhado: 'consultivo/detalhista',
    informal_leve: 'informal/amigável',
    cordial_padrao: 'cordial/equilibrado',
  };
  const topStyleEntry = Object.entries(props.stylesCount || {}).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const topTopics = Object.entries(props.topicsCount || {})
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 3)
    .map(([topic]) => topic);

  const styleText = topStyleEntry ? (styleLabels[topStyleEntry[0]] || topStyleEntry[0]) : 'cordial';
  const topicsText = topTopics.length > 0 ? `; dúvidas frequentes: ${topTopics.join(', ')}` : '';
  return `DNA evolutivo (${total} atendimentos): perfil comum ${styleText}${topicsText}.`;
}

async function evolveStorePersonalityFromTurn({
  companyId = 'default',
  storeId = null,
  agentKey = 'default',
  message = '',
  customerProfile = null,
  continuity = null,
  greetingIdx = null,
} = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanMsg = String(message || '').trim();
  if (!cleanCompany || cleanMsg.length < 2) return { stored: false };

  const currentDna = await recallStorePersonalityDNA({ companyId: cleanCompany, storeId, agentKey });
  const nextInteractions = currentDna.interactionsCount + 1;
  const nextStyles = { ...currentDna.stylesCount };
  if (customerProfile?.styleId) {
    nextStyles[customerProfile.styleId] = Number(nextStyles[customerProfile.styleId] || 0) + 1;
  }

  const nextTopics = { ...currentDna.topicsCount };
  try {
    const detected = extractTopics(cleanMsg);
    for (const topic of detected) {
      nextTopics[topic] = Number(nextTopics[topic] || 0) + 1;
    }
  } catch (_) {}

  const nextBurstCount = currentDna.burstInteractionsCount + (Number(continuity?.burstLinesCount || 1) > 1 ? 1 : 0);
  const nextProps = {
    storeId: storeId || null,
    agentKey,
    interactionsCount: nextInteractions,
    stylesCount: nextStyles,
    topicsCount: nextTopics,
    burstInteractionsCount: nextBurstCount,
    lastGreetingIdx: Number.isInteger(greetingIdx) ? greetingIdx : currentDna.lastGreetingIdx,
    lastStageId: continuity?.stageId || null,
    updatedAt: new Date().toISOString(),
  };

  const summaryLine = buildDnaSummaryLine(nextProps);
  const cacheKey = `${cleanCompany}:${currentDna.nodeKey}`;
  dnaCache.set(cacheKey, {
    fetchedAt: Date.now(),
    dna: {
      ...currentDna,
      ...nextProps,
      summaryLine,
    },
  });

  try {
    await query(
      `INSERT INTO agent_memory_nodes (
        company_id, agent_key, memory_scope, node_key, node_type, category,
        label, content, searchable_text, properties, provenance,
        weight, occurrences, confidence, status, memory_layer, created_at, last_seen_at, updated_at
      ) VALUES (
        $1, '_system_', 'company_shared', $2, 'store_personality_dna', 'personalidade_loja',
        $3, $4, $5, $6::jsonb, $7::jsonb,
        10, 1, 0.9, 'active', 'company_shared', NOW(), NOW(), NOW()
      )
      ON CONFLICT (company_id, agent_key, node_key) DO UPDATE SET
        label = EXCLUDED.label,
        content = EXCLUDED.content,
        searchable_text = EXCLUDED.searchable_text,
        properties = EXCLUDED.properties,
        weight = LEAST(100, agent_memory_nodes.weight + 1),
        occurrences = COALESCE(agent_memory_nodes.occurrences, 1) + 1,
        last_seen_at = NOW(),
        updated_at = NOW()`,
      [
        cleanCompany,
        currentDna.nodeKey,
        `DNA de Personalidade (${currentDna.scopeKey})`,
        summaryLine || 'DNA de Personalidade da Loja',
        `${currentDna.scopeKey} ${summaryLine}`.trim(),
        JSON.stringify(nextProps),
        JSON.stringify({ source: 'storePersonalityEngine', agentKey }),
      ]
    );
    return { stored: true, interactionsCount: nextInteractions };
  } catch (_) {
    return { stored: false, interactionsCount: nextInteractions };
  }
}

function buildStorePersonalityPromptBlock({
  continuity = {},
  customerProfile = {},
  greetingVariation = {},
  storeDna = {},
  isGreetingOnly = false,
} = {}) {
  const lines = ['[CONTINUIDADE & PERSONALIDADE]'];
  lines.push(`- Etapa: ${continuity.stageLabel || 'Abertura'}.`);

  if (continuity.burstLinesCount > 1) {
    lines.push(`- Cliente enviou ${continuity.burstLinesCount} mensagens seguidas: responda tudo junto de forma coesa.`);
  }
  if (continuity.lastAssistantQuestion && !isGreetingOnly) {
    lines.push(`- Pergunta pendente anterior: "${continuity.lastAssistantQuestion}".`);
  }
  if (Array.isArray(continuity.settledFacts) && continuity.settledFacts.length > 0 && !isGreetingOnly) {
    lines.push(`- Já definido (não re-perguntar): ${continuity.settledFacts.slice(0, 3).join('; ')}.`);
  }
  if (greetingVariation?.directive) {
    lines.push(`- Abertura: ${greetingVariation.directive}`);
  }
  if (customerProfile?.directive && !isGreetingOnly) {
    lines.push(`- Perfil do cliente: ${customerProfile.directive}`);
  }
  if (storeDna?.summaryLine && !isGreetingOnly) {
    lines.push(`- ${storeDna.summaryLine}`);
  }

  return lines.join('\n').slice(0, isGreetingOnly ? 260 : 480);
}

function resetLocalPersonalityCaches() {
  dnaCache.clear();
  greetingRotationByScope.clear();
}

module.exports = {
  getBrazilPeriodGreeting,
  analyzeConversationContinuity,
  analyzeCustomerProfile,
  selectGreetingVariation,
  recallStorePersonalityDNA,
  evolveStorePersonalityFromTurn,
  buildStorePersonalityPromptBlock,
  resetLocalPersonalityCaches,
};
