/**
 * ConversationMemory Engine — Memória Ativa Real em 5 Níveis do ZAPFLOW AI
 *
 * Nível 1: Memória da Mensagem (última interação, timestamp, canal)
 * Nível 2: Memória da Conversa (resumo, pendências, sentimento, estágio do funil)
 * Nível 3: Memória do Cliente (fatos do cliente, nome, cidade/endereço, preferências, objeções)
 * Nível 4: Memória Comercial (produtos de interesse, quantidades, capacidade, cotações, condições)
 * Nível 5: Memória do Atendente (aprendizados aplicados para futuras respostas)
 *
 * Classificação de Fatos:
 * - temporary_context
 * - conversation_context
 * - customer_fact
 * - commercial_intent
 * - preference
 * - objection
 * - purchase_intent
 * - important_information
 * - learned_response
 *
 * Suporte a:
 * - Resolução de conflitos / atualização de fatos (novo dado substitui dado contraditório anterior)
 * - Importance (1 a 10), Confidence (0.0 a 1.0), Source ('customer'|'agent'|'inferred')
 * - Isolamento total por company_id (multi-tenant)
 * - Persistência no PostgreSQL na tabela ai_conversation_memory
 */

const { query } = require('../src/infrastructure/config/database');

function getContextTokenService() {
  return require('./contextTokenService');
}

const MEMORY_CATEGORIES = {
  TEMPORARY_CONTEXT: 'temporary_context',
  CONVERSATION_CONTEXT: 'conversation_context',
  CUSTOMER_FACT: 'customer_fact',
  COMMERCIAL_INTENT: 'commercial_intent',
  PREFERENCE: 'preference',
  OBJECTION: 'objection',
  PURCHASE_INTENT: 'purchase_intent',
  IMPORTANT_INFO: 'important_information',
  LEARNED_RESPONSE: 'learned_response',
};

const PRODUCT_EXCLUDE_REGEX = /(?:churrasqueira|trio|forno|fog[aã]o|caixa|d['’]?\s*agua|d['’]?\s*água|reservat[oó]rio|tijolo|milheiro|cimento|bloco|telha|areia|brita|produto|material|pre[çc]o|valor|quanto|qual|entrega\s+d[ao]|loja|gr[aá]tis|frete|sem\s+custo|promo[çc][aã]o|desconto)/i;

// Normalização de chave de fato para evitar duplicação
function normalizeFactKey(key = '') {
  return String(key)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Recupera ou inicializa a memória de um cliente/conversa por telefone/contactId e companyId.
 */
async function getConversationMemory({ contactId, phone, companyId = 'default', sessionId }) {
  const normalizedId = String(contactId || phone || '').trim();
  const normalizedPhone = String(phone || contactId || '').trim();
  const cleanCompany = String(companyId || 'default').trim();
  if (!normalizedId) return null;
  const cleanSessionId = sessionId ? String(sessionId).trim() : null;

  try {
    const tokenService = getContextTokenService();
    let res;
    if (cleanSessionId) {
      res = await query(
        `SELECT contact_id, company_id, phone, name, intent, sentiment, session_id, tags, summary, metrics, messages, context_token, last_updated, updated_at
         FROM ai_conversation_memory
         WHERE (contact_id = $1 OR phone = $2) AND company_id = $3 AND session_id = $4
         LIMIT 1`,
        [normalizedId, normalizedPhone, cleanCompany, cleanSessionId]
      );
    } else {
      res = await query(
        `SELECT contact_id, company_id, phone, name, intent, sentiment, session_id, tags, summary, metrics, messages, context_token, last_updated, updated_at
         FROM ai_conversation_memory
         WHERE (contact_id = $1 OR phone = $2) AND company_id = $3
         ORDER BY updated_at DESC
         LIMIT 1`,
        [normalizedId, normalizedPhone, cleanCompany]
      );
    }

    const row = res.rows[0] || null;
    let convTokenRow = null;
    if (!row?.context_token) {
      const convRes = await query(
        `SELECT conv.context_token, conv.context_token_meta, conv.summary, conv.lead_intent, conv.funnel_stage, l.name, l.phone
         FROM conversations conv
         LEFT JOIN leads l ON l.id = conv.lead_id
         WHERE conv.company_id = $1
           AND (conv.remote_jid = $2 OR l.phone = $3 OR conv.remote_jid = $3)
           AND conv.context_token IS NOT NULL
         ORDER BY conv.last_message_at DESC NULLS LAST, conv.updated_at DESC
         LIMIT 1`,
        [cleanCompany, normalizedId, normalizedPhone]
      ).catch(() => ({ rows: [] }));
      convTokenRow = convRes.rows[0] || null;
    }

    const rawContextToken = row?.context_token || convTokenRow?.context_token || null;
    const contextTokenDecoded = rawContextToken
      ? tokenService.decodeContextToken(rawContextToken, cleanCompany)
      : null;

    if (row || contextTokenDecoded) {
      const metrics = typeof row?.metrics === 'object' && row?.metrics !== null ? row.metrics : {};
      const tokenFacts = contextTokenDecoded?.facts || {};
      const tokenCommercial = contextTokenDecoded?.commercial || {};

      // Níveis de memória estruturados armazenados em metrics (live overrides historical token)
      const facts = { ...tokenFacts, ...(metrics.facts || {}) };
      const commercial = {
        activeProduct: tokenCommercial.activeProduct || null,
        capacity: tokenCommercial.capacity || null,
        quantity: tokenCommercial.quantity || null,
        quotedPrice: tokenCommercial.quotedPrice || null,
        deliveryCity: tokenCommercial.deliveryCity || null,
        paymentPreference: tokenCommercial.paymentPreference || null,
        ...(metrics.commercial || {}),
      };
      const pendingQuestions = metrics.pendingQuestions || [];

      return {
        contactId: row?.contact_id || normalizedId,
        phone: row?.phone || convTokenRow?.phone || normalizedPhone,
        name: row?.name || contextTokenDecoded?.name || convTokenRow?.name || 'Cliente',
        companyId: row?.company_id || cleanCompany,
        sessionId,
        intent: row?.intent || contextTokenDecoded?.intent || convTokenRow?.lead_intent || 'information',
        sentiment: row?.sentiment || contextTokenDecoded?.sentiment || 'neutral',
        tags: Array.isArray(row?.tags) ? row.tags : (contextTokenDecoded?.tags || []),
        summary: row?.summary || convTokenRow?.summary || '',
        messages: Array.isArray(row?.messages) ? row.messages : [],
        lastUpdated: row?.last_updated || null,
        facts, // Nível 3
        commercial, // Nível 4
        pendingQuestions, // Nível 2
        metrics,
        contextToken: rawContextToken,
        contextTokenDecoded,
        contextTokenMeta: metrics.contextTokenMeta || convTokenRow?.context_token_meta || null,
      };
    }
  } catch (err) {
    console.warn('[ConversationMemory] Erro ao carregar memória do DB:', err.message);
  }

  // Estrutura vazia padrão
  return {
    contactId: normalizedId,
    phone: normalizedPhone,
    name: 'Cliente',
    companyId,
    sessionId,
    intent: 'information',
    sentiment: 'neutral',
    tags: [],
    summary: '',
    messages: [],
    lastUpdated: new Date().toISOString(),
    facts: {},
    commercial: {
      activeProduct: null,
      capacity: null,
      quantity: null,
      quotedPrice: null,
      deliveryCity: null,
      paymentPreference: null,
    },
    pendingQuestions: [],
    metrics: {},
  };
}

/**
 * Atualiza ou insere um fato do cliente (Nível 3/4) resolvendo conflitos.
 */
function setCustomerFact(memory, { key, value, category = MEMORY_CATEGORIES.CUSTOMER_FACT, importance = 5, confidence = 1.0, source = 'customer' }) {
  if (!memory || !key) return;
  if (!memory.facts) memory.facts = {};

  const normKey = normalizeFactKey(key);
  const now = new Date().toISOString();

  // Se já existe, atualizamos o fato (ex: nova capacidade informada substitui a anterior)
  const existing = memory.facts[normKey];
  memory.facts[normKey] = {
    key: normKey,
    label: key,
    value: String(value).trim(),
    category,
    importance: Math.min(10, Math.max(1, Number(importance) || 5)),
    confidence: Math.min(1.0, Math.max(0.0, Number(confidence) || 1.0)),
    source,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    lastUsedAt: now,
  };

  // Mapeamentos automáticos para memória comercial (Nível 4)
  if (!memory.commercial) memory.commercial = {};
  if (normKey.includes('produto') || normKey === 'product') {
    memory.commercial.activeProduct = String(value).trim();
  } else if (normKey.includes('capacidade') || normKey === 'capacity' || normKey.includes('litros')) {
    memory.commercial.capacity = String(value).trim();
  } else if (normKey.includes('quantidade') || normKey === 'quantity') {
    memory.commercial.quantity = String(value).trim();
  } else if (normKey.includes('cidade') || normKey.includes('bairro') || normKey === 'city' || normKey.includes('endereco') || normKey === 'address') {
    const trimmedVal = String(value).trim();
    if (!PRODUCT_EXCLUDE_REGEX.test(trimmedVal) && trimmedVal.length >= 3 && trimmedVal !== '-') {
      if (normKey.includes('cidade') || normKey === 'city') {
        memory.commercial.deliveryCity = trimmedVal;
      }
      if (normKey.includes('bairro') || normKey.includes('endereco') || normKey === 'address') {
        memory.commercial.neighborhood = trimmedVal;
      }
    }
  } else if (normKey.includes('pagamento') || normKey === 'payment') {
    memory.commercial.paymentPreference = String(value).trim();
  } else if (normKey.includes('preco') || normKey === 'price' || normKey.includes('orcamento')) {
    memory.commercial.quotedPrice = String(value).trim();
  }
}

/**
 * Normaliza capacidades de reservatórios e caixas d'água em formato canônico
 */
function normalizeCapacity(text = '') {
  if (!text || typeof text !== 'string') return null;
  const clean = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  // 10.000 Litros (must be checked BEFORE 1.000 to prevent substring collisions)
  if (/\b(?:10\s*(?:mil|k)|10000|10\.000|dez\s*mil)\b/i.test(clean)) {
    return '10.000 Litros';
  }
  // 5.000 Litros
  if (/\b(?:5\s*(?:mil|k)|5000|5\.000|cinco\s*mil)\b/i.test(clean)) {
    return '5.000 Litros';
  }
  // 3.000 Litros
  if (/\b(?:3\s*(?:mil|k)|3000|3\.000|tres\s*mil)\b/i.test(clean)) {
    return '3.000 Litros';
  }
  // 2.000 Litros
  if (/\b(?:2\s*(?:mil|k)|2000|2\.000|dois\s*mil)\b/i.test(clean)) {
    return '2.000 Litros';
  }
  // 1.000 Litros
  if (/\b(?:1\s*(?:mil|k)|1000|1\.000|um\s*mil|mil\s*litros|mil\s*l\b)\b/i.test(clean)) {
    return '1.000 Litros';
  }
  // 500 Litros
  if (/\b(?:500|quinhentos)\s*(?:l\b|litros|lts)?\b/i.test(clean)) {
    return '500 Litros';
  }
  // 310 Litros
  if (/\b(?:310)\s*(?:l\b|litros|lts)?\b/i.test(clean)) {
    return '310 Litros';
  }

  // Genérico numérico com litros / L
  const genMatch = clean.match(/(\d+[\.,]?\d*)\s*(?:mil\s*l|mil\s*litros|litros|lts|l\b)/i);
  if (genMatch && genMatch[1]) {
    const num = parseFloat(genMatch[1].replace(',', '.'));
    if (num > 0) {
      if (clean.includes('mil') && num < 100) return (num * 1000).toLocaleString('pt-BR') + ' Litros';
      return num.toLocaleString('pt-BR') + ' Litros';
    }
  }

  return null;
}

/**
 * Detecta e extrai fatos automaticamente do texto e metadados.
 */
function extractFactsFromContext(text = '', analysis = {}, memory) {
  const lower = text.toLowerCase();

  // 1. Extração de Produto e Capacidade (ex: Caixa d'água 5000L / Churrasqueira)
  if (lower.includes('caixa d') || lower.includes('caixa d’agua') || lower.includes('caixa dagua') || lower.includes('caixa d água')) {
    setCustomerFact(memory, {
      key: 'produto_interesse',
      value: "Caixa d'água",
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 9,
    });
  } else if (lower.includes('churrasqueira')) {
    setCustomerFact(memory, {
      key: 'produto_interesse',
      value: 'Churrasqueira pré-moldada',
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 9,
    });
  } else if (lower.includes('cimento')) {
    setCustomerFact(memory, {
      key: 'produto_interesse',
      value: 'Cimento',
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 8,
    });
  } else if (lower.includes('tijolo')) {
    setCustomerFact(memory, {
      key: 'produto_interesse',
      value: 'Tijolos',
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 8,
    });
  }

  // Capacidade em litros com normalização robusta
  const detectedCapacity = normalizeCapacity(text);
  if (detectedCapacity) {
    setCustomerFact(memory, {
      key: 'capacidade',
      value: detectedCapacity,
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 9,
    });
    // Se nenhum produto específico foi identificado ainda, capacidade em litros indica Caixa d'água
    if (!memory.commercial?.activeProduct) {
      setCustomerFact(memory, {
        key: 'produto_interesse',
        value: "Caixa d'água",
        category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
        importance: 8,
      });
    }
  }

  // Forma de pagamento
  if (lower.includes('pix')) {
    setCustomerFact(memory, {
      key: 'forma_pagamento',
      value: 'PIX (à vista com desconto)',
      category: MEMORY_CATEGORIES.PREFERENCE,
      importance: 8,
    });
  } else if (lower.includes('cartao') || lower.includes('cartão') || lower.includes('parcelar') || lower.includes('10x')) {
    setCustomerFact(memory, {
      key: 'forma_pagamento',
      value: 'Cartão de crédito parcelado',
      category: MEMORY_CATEGORIES.PREFERENCE,
      importance: 8,
    });
  }

  // CEP ou Bairro
  const cepMatch = text.match(/\b\d{5}-?\d{3}\b/);
  if (cepMatch) {
    setCustomerFact(memory, {
      key: 'cep_entrega',
      value: cepMatch[0],
      category: MEMORY_CATEGORIES.CUSTOMER_FACT,
      importance: 9,
    });
  }
  const bairroMatch = text.match(/(?:bairro|no bairro|moro no|sou do)\s+([a-zA-ZÀ-ÿ\s]{3,30})/i);
  if (bairroMatch && bairroMatch[1]) {
    const rawBairro = bairroMatch[1].replace(/[?.,!].*$/, '').trim();
    if (rawBairro.length > 2 && !rawBairro.toLowerCase().includes('qual') && !rawBairro.toLowerCase().includes('quanto') && !PRODUCT_EXCLUDE_REGEX.test(rawBairro)) {
      setCustomerFact(memory, {
        key: 'bairro_entrega',
        value: rawBairro,
        category: MEMORY_CATEGORIES.CUSTOMER_FACT,
        importance: 8,
      });
    }
  }

  // Localização / Entrega (apenas preposições de destino como para/pra/em, NUNCA 'de/da/do' de produto)
  const cityMatch = text.match(/(?:entrega|entregam|entregas|envio|frete|manda)(?:\s+[ée])?\s+(?:para|pra|em|no|na)\s+([a-zA-ZÀ-ÿ\s]{3,30})/i) ||
                    text.match(/(?:sou|moro|estou)\s+(?:de|em)\s+([a-zA-ZÀ-ÿ\s]{3,30})/i);
  if (cityMatch && cityMatch[1]) {
    let rawCity = cityMatch[1].replace(/[?.,!].*$/, '').trim();
    const lowerCity = rawCity.toLowerCase();
    if (rawCity.length > 2 && !lowerCity.includes('quanto') && !lowerCity.includes('onde') && !lowerCity.includes('qual') && !lowerCity.includes('aqui') && !PRODUCT_EXCLUDE_REGEX.test(rawCity)) {
      // Capitalização elegante de cidades
      rawCity = rawCity.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
      setCustomerFact(memory, {
        key: 'cidade_entrega',
        value: rawCity,
        category: MEMORY_CATEGORIES.CUSTOMER_FACT,
        importance: 8,
      });
    }
  }

  // Objeção de compra (ex: "vou pensar", "está caro")
  if (lower.includes('vou pensar') || lower.includes('depois vejo') || lower.includes('falo com meu') || lower.includes('falar com')) {
    setCustomerFact(memory, {
      key: 'objecao_compra',
      value: 'Pediu tempo para pensar / decidir ou consultar terceiro',
      category: MEMORY_CATEGORIES.OBJECTION,
      importance: 7,
    });
  } else if (lower.includes('caro') || lower.includes('desconto')) {
    setCustomerFact(memory, {
      key: 'objecao_compra',
      value: 'Sensibilidade a preço / solicitou desconto',
      category: MEMORY_CATEGORIES.OBJECTION,
      importance: 7,
    });
  }

  // Quantidade de materiais (ex: "2 milheiros", "50 sacos", "3 caixas", "10 barras")
  const qtyMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(milheiros?|sacos?|barras?|metros?|m[²³]|latas?|pe[çc]as?|unidades?|caixas?|baldes?)/i);
  if (qtyMatch) {
    const formattedQty = `${qtyMatch[1]} ${qtyMatch[2].toLowerCase()}`;
    memory.commercial = memory.commercial || {};
    memory.commercial.quantity = formattedQty;
    setCustomerFact(memory, {
      key: 'quantidade_solicitada',
      value: formattedQty,
      category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
      importance: 9,
    });
  }

  // Nome declarado pelo cliente (ex: "me chamo Marcos", "sou o Roberto", "aqui é a Claudia")
  const nameMatch = text.match(/(?:meu nome [ée]|me chamo|sou o|sou a|aqui [ée] o|aqui [ée] a|pode chamar de)\s+([a-záéíóúâêîôûãõç]{3,20})/i);
  if (nameMatch && nameMatch[1]) {
    const candidateName = nameMatch[1].trim();
    const forbidden = ['cliente', 'quanto', 'amigo', 'amiga', 'preco', 'preço', 'deposito', 'loja', 'entrega'];
    if (!forbidden.includes(candidateName.toLowerCase())) {
      const formattedName = candidateName.charAt(0).toUpperCase() + candidateName.slice(1).toLowerCase();
      memory.name = formattedName;
      setCustomerFact(memory, {
        key: 'nome_cliente',
        value: formattedName,
        category: MEMORY_CATEGORIES.CUSTOMER_FACT,
        importance: 9,
      });
    }
  }

  // Urgência de entrega
  if (/(urgente|pra hoje|para hoje|amanh[ãa]|obra parada|concretagem|hoje cedo|preciso rapido)/i.test(text)) {
    setCustomerFact(memory, {
      key: 'urgencia_obra',
      value: 'Alta Urgência (Hoje/Amanhã)',
      category: MEMORY_CATEGORIES.IMPORTANT_INFO,
      importance: 8,
    });
  }

  // Fatos vindos da análise da IA (se fornecidos)
  if (analysis && typeof analysis === 'object') {
    if (analysis.address) {
      setCustomerFact(memory, {
        key: 'endereco_completo',
        value: analysis.address,
        category: MEMORY_CATEGORIES.CUSTOMER_FACT,
        importance: 9,
      });
    }
    if (analysis.product_name) {
      setCustomerFact(memory, {
        key: 'produto_interesse',
        value: analysis.product_name,
        category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
        importance: 9,
      });
    }
    if (analysis.product_capacity) {
      setCustomerFact(memory, {
        key: 'capacidade',
        value: analysis.product_capacity,
        category: MEMORY_CATEGORIES.COMMERCIAL_INTENT,
        importance: 9,
      });
    }
    if (analysis.facts_learned && typeof analysis.facts_learned === 'object') {
      for (const [k, v] of Object.entries(analysis.facts_learned)) {
        if (v) {
          setCustomerFact(memory, {
            key: k,
            value: v,
            category: MEMORY_CATEGORIES.CUSTOMER_FACT,
            importance: 8,
          });
        }
      }
    }
  }
}

/**
 * Salva a memória atualizada no banco de dados com segurança transacional e merge.
 */
async function persistConversationMemory(memory, companyId = 'default') {
  if (!memory || (!memory.contactId && !memory.phone)) return;

  const cleanCompany = String(companyId || memory.companyId || 'default').trim();
  const sessionId = String(memory.sessionId || 'default').trim();
  const contactId = memory.contactId || memory.phone;
  const phone = memory.phone || memory.contactId;
  const metrics = {
    ...(memory.metrics || {}),
    facts: memory.facts || {},
    commercial: memory.commercial || {},
    pendingQuestions: memory.pendingQuestions || [],
    memoriesUpdatedCount: ((memory.metrics?.memoriesUpdatedCount || 0) + 1),
  };

  try {
    await query(
      `INSERT INTO ai_conversation_memory (
        contact_id, company_id, phone, name, intent, sentiment, session_id,
        tags, summary, metrics, messages, last_updated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $11, $7, $8, $9::jsonb, $10::jsonb, NOW(), NOW(), NOW())
      ON CONFLICT (company_id, session_id, contact_id) DO UPDATE SET
        name = COALESCE(NULLIF(EXCLUDED.name, ''), ai_conversation_memory.name),
        phone = COALESCE(NULLIF(EXCLUDED.phone, ''), ai_conversation_memory.phone),
        intent = EXCLUDED.intent,
        sentiment = EXCLUDED.sentiment,
        tags = EXCLUDED.tags,
        summary = EXCLUDED.summary,
        metrics = EXCLUDED.metrics,
        messages = EXCLUDED.messages,
        last_updated = NOW(),
        updated_at = NOW()
      WHERE ai_conversation_memory.messages IS DISTINCT FROM EXCLUDED.messages
        OR ai_conversation_memory.summary IS DISTINCT FROM EXCLUDED.summary
        OR ai_conversation_memory.intent IS DISTINCT FROM EXCLUDED.intent
        OR ai_conversation_memory.sentiment IS DISTINCT FROM EXCLUDED.sentiment
        OR ai_conversation_memory.tags IS DISTINCT FROM EXCLUDED.tags
        OR (ai_conversation_memory.metrics - 'memoriesUpdatedCount') IS DISTINCT FROM (EXCLUDED.metrics - 'memoriesUpdatedCount')`,
      [
        contactId,
        cleanCompany,
        phone,
        memory.name || 'Cliente',
        memory.intent || 'information',
        memory.sentiment || 'neutral',
        memory.tags || [],
        memory.summary || '',
        JSON.stringify(metrics),
        JSON.stringify((memory.messages || []).slice(-40)),
        sessionId,
      ]
    );
  } catch (err) {
    throw err;
  }
}

/**
 * Constrói o bloco de prompt formatado em 5 níveis para o LLM.
 */
function buildContextualPrompt(memory) {
  if (!memory) return '';

  const sections = [];
  sections.push('[MEMÓRIA ATIVA DO CLIENTE & CONTEXTO MULTI-NÍVEL]');

  // Nível 3 & 4: Fatos e Contexto Comercial
  const factsList = Object.values(memory.facts || {})
    .sort((a, b) => b.importance - a.importance)
    .map(f => `- ${f.label || f.key}: "${f.value}" (confiança: ${Math.round(f.confidence * 100)}%)`);

  if (memory.commercial?.activeProduct) {
    sections.push(`- PRODUTO ATUAL EM FOCO: ${memory.commercial.activeProduct}`);
  }
  if (memory.commercial?.capacity) {
    sections.push(`- CAPACIDADE / MEDIDA DEFINIDA: ${memory.commercial.capacity}`);
  }
  if (memory.commercial?.quantity) {
    sections.push(`- QUANTIDADE DEFINIDA: ${memory.commercial.quantity}`);
  }
  if (memory.commercial?.deliveryCity) {
    sections.push(`- DESTINO DE ENTREGA / CIDADE: ${memory.commercial.deliveryCity}`);
  }
  if (memory.commercial?.paymentPreference) {
    sections.push(`- FORMA DE PAGAMENTO DEFINIDA: ${memory.commercial.paymentPreference}`);
  }
  if (memory.commercial?.quotedPrice) {
    sections.push(`- PREÇO JÁ COTADO: ${memory.commercial.quotedPrice}`);
  }

  if (factsList.length > 0) {
    sections.push('FATOS CONSOLIDADOS DO CLIENTE (NÃO RE-PERGUNTAR):');
    sections.push(factsList.join('\n'));
  }

  if (memory.contextTokenDecoded) {
    const tokenBlock = getContextTokenService().formatContextTokenForPrompt(memory.contextTokenDecoded);
    if (tokenBlock) {
      sections.push(tokenBlock);
    }
  }

  if (memory.metrics?.algorithm || memory.algorithm) {
    const algo = memory.metrics?.algorithm || memory.algorithm;
    let algoBlock = `ALGORITMO VINCULADO AO CLIENTE (${algo.code || algo.algorithmCode || 'ALGO-01'} - ${algo.name || algo.algorithmName || 'Padrão'}):\n` +
      `- Estilo: ${algo.styleLabel || algo.style || 'Direto & Objetivo'}\n`;
    if (algo.customerArchetypeLabel) {
      algoBlock += `- Arquétipo do Comprador: ${algo.customerArchetypeLabel} (${algo.customerArchetype})\n` +
        `- Conduta Recomendada: ${algo.archetypeGuidance}\n`;
    }
    algoBlock += `- Diretriz Estrita Anti-Delírio: ${algo.directive || 'Atenha-se 100% aos dados oficiais cadastrados da loja.'}`;
    sections.push(algoBlock);
  }

  if (memory.pendingQuestions && memory.pendingQuestions.length > 0) {
    sections.push(`PENDÊNCIAS DA CONVERSA: ${memory.pendingQuestions.join('; ')}`);
  }

  // Regras de Ouro de Continuidade, Verdade Oficial e Concisão
  sections.push(
    'REGRA CRÍTICA DE CONTINUIDADE E SEGUIMENTO REAL: Você JAMAIS deve pedir informações que já constam na memória acima. ' +
    'Se o cliente fornecer um dado ou responder sua pergunta, você DEVE confirmar diretamente esse dado primeiro, e só então fazer uma pergunta de próximo passo. ' +
    'Mantenha a resposta alinhada ao estilo e extensão configurados para o atendente. ' +
    'NUNCA invente preços, descontos, estoques ou prazos não cadastrados; atenha-se aos dados oficiais da loja.'
  );

  return sections.join('\n');
}

/**
 * Compacta conversas longas preservando fatos do cliente e resumo rolante dos turnos antigos,
 * mantendo apenas os últimos N turnos na janela direta para economizar tokens e manter velocidade em CPU.
 */
function compactConversationHistory(history = [], { maxRecentMessages = 6, maxSummaryChars = 360, catalog = [] } = {}) {
  const safeLimit = Math.max(2, Number(maxRecentMessages) || 6);
  const safeSummaryMax = Math.max(120, Number(maxSummaryChars) || 360);
  const normalized = (Array.isArray(history) ? history : [])
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const isAssistant = entry.role === 'assistant' || entry.role === 'bot' || entry.role === 'system'
        || entry.from === 'agent' || entry.from === 'bot' || entry.from === 'system'
        || Boolean(entry.fromMe || entry.from_me);
      const content = String(entry.content ?? entry.text ?? '').trim();
      if (!content) return null;
      return { role: isAssistant ? 'assistant' : 'user', content };
    })
    .filter(Boolean);

  if (normalized.length <= safeLimit) {
    return {
      recentMessages: normalized,
      olderMessages: [],
      compactedCount: 0,
      rollingSummary: '',
      extractedFacts: {},
    };
  }

  const olderMessages = normalized.slice(0, normalized.length - safeLimit);
  const recentMessages = normalized.slice(-safeLimit);
  const scratchMemory = { facts: {}, commercial: {}, metrics: {} };
  const productMentions = [];
  const ignoredUnitsOrTime = new Set([
    'dia', 'dias', 'hora', 'horas', 'minuto', 'minutos', 'segundo', 'segundos',
    'mes', 'meses', 'ano', 'anos', 'vez', 'vezes', 'real', 'reais', 'porcento',
    'agora', 'hoje', 'amanha', 'ontem', 'parcela', 'parcelas', 'entrega', 'prazo',
  ]);
  const genericQtyItemRegex = /\b(\d+(?:[.,]\d+)?(?:\s*(?:mil(?:heiros?)?|centenas?))?)\s*(?:x|sacos?|un(?:idades?)?|pecas?|metros?|m2|m3|caixas?|fardos?|latas?|litros?|pares?|kits?|modelos?)?\s*(?:de\s+)?([a-zÀ-ÿ0-9][a-zÀ-ÿ0-9\-]*(?:\s+(?:de\s+)?[a-zÀ-ÿ0-9\-]+){0,2})/gi;
  const catalogItems = Array.isArray(catalog) ? catalog : [];

  for (const msg of olderMessages) {
    if (msg.role !== 'user') continue;
    try {
      extractFactsFromContext(msg.content, {}, scratchMemory);
    } catch (_) {}
    let match;
    while ((match = genericQtyItemRegex.exec(msg.content)) !== null) {
      const qtyRaw = match[1].replace(/\s+/g, ' ').trim();
      const tailWords = match[2]
        .replace(/\s+(?:quanto|custa|fica|sai|e|mais|com|por|para|pra|pro|na|no|em)\b.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      const firstWord = tailWords.split(/\s+/)[0]?.toLowerCase() || '';
      if (!tailWords || tailWords.length < 2 || ignoredUnitsOrTime.has(firstWord)) continue;
      const label = `${qtyRaw} ${tailWords}`;
      const existingIdx = productMentions.findIndex((item) => item.toLowerCase().includes(firstWord));
      if (existingIdx >= 0) {
        productMentions[existingIdx] = label;
      } else {
        productMentions.push(label);
      }
    }
    if (catalogItems.length > 0 && productMentions.length < 5) {
      const msgLow = msg.content.toLowerCase();
      for (const catItem of catalogItems) {
        const cname = String(catItem?.name || catItem?.normName || '').trim();
        if (!cname) continue;
        const firstTok = cname.toLowerCase().split(/\s+/)[0];
        if (firstTok && firstTok.length >= 3 && msgLow.includes(firstTok)) {
          if (!productMentions.some((item) => item.toLowerCase().includes(firstTok))) {
            productMentions.push(cname);
          }
        }
      }
    }
  }

  const parts = [];
  if (scratchMemory.facts?.nome?.value) parts.push(`Nome: ${scratchMemory.facts.nome.value}`);
  if (productMentions.length > 0) {
    parts.push(`Itens citados: ${productMentions.slice(0, 5).join(', ')}`);
  } else if (scratchMemory.commercial?.activeProduct) {
    parts.push(`Produto: ${scratchMemory.commercial.activeProduct}`);
  }
  if (scratchMemory.commercial?.capacity) parts.push(`Medida: ${scratchMemory.commercial.capacity}`);
  if (scratchMemory.commercial?.deliveryCity || scratchMemory.commercial?.neighborhood) {
    parts.push(`Entrega: ${scratchMemory.commercial.neighborhood || scratchMemory.commercial.deliveryCity}`);
  }
  if (scratchMemory.commercial?.paymentPreference) {
    parts.push(`Pagamento: ${scratchMemory.commercial.paymentPreference}`);
  }

  const lastOlderAssistant = [...olderMessages].reverse().find((m) => m.role === 'assistant');
  if (lastOlderAssistant && /\?/.test(lastOlderAssistant.content)) {
    const firstQ = lastOlderAssistant.content.split(/\n/)[0].trim().slice(0, 100);
    if (firstQ) parts.push(`Último tópico: ${firstQ}`);
  }

  let rollingSummary = parts.join(' | ');
  if (!rollingSummary) {
    const lastOlderUser = [...olderMessages].reverse().find((m) => m.role === 'user');
    rollingSummary = lastOlderUser
      ? `Histórico anterior (${olderMessages.length} msgs): cliente tratou de "${lastOlderUser.content.slice(0, 120)}"`
      : `Conversa com ${olderMessages.length} mensagens anteriores já registradas.`;
  }
  if (rollingSummary.length > safeSummaryMax) {
    rollingSummary = `${rollingSummary.slice(0, safeSummaryMax - 3).trim()}...`;
  }

  return {
    recentMessages,
    olderMessages,
    compactedCount: olderMessages.length,
    rollingSummary,
    extractedFacts: scratchMemory.facts,
  };
}

const operationalStateCache = new Map();

function buildOperationalCacheKey({ companyId = 'default', storeId = null, sessionId = 'main', contactId = '' }) {
  return `${String(companyId || 'default').trim()}:${String(storeId || 'no_store').trim()}:${String(sessionId || 'main').trim()}:${String(contactId || '').trim()}`;
}

function clearOperationalStateCache() {
  operationalStateCache.clear();
}

function buildEmptyOperationalState({
  companyId = 'default',
  storeId = null,
  storeName = null,
  sessionId = 'main',
  contactId = '',
  phone = '',
  customerName = 'Cliente',
  agentKey = null,
  agentName = null,
} = {}) {
  return {
    customer: {
      contactId: String(contactId || phone || '').trim(),
      phone: String(phone || contactId || '').trim(),
      name: String(customerName || 'Cliente').trim() || 'Cliente',
    },
    companyId: String(companyId || 'default').trim(),
    sessionId: String(sessionId || 'main').trim(),
    storeId: storeId ? String(storeId).trim() : null,
    storeName: storeName ? String(storeName).trim() : null,
    agentKey: agentKey ? String(agentKey).trim() : null,
    agentName: agentName ? String(agentName).trim() : null,
    cartItems: [],
    totals: {
      productsSubtotalCents: 0,
      discountCents: 0,
      freightCents: 0,
      orderTotalCents: 0,
    },
    delivery: { mode: null, city: null, neighborhood: null, cep: null, address: null },
    payment: { method: null, installments: null },
    pendingQuestions: [],
    lastTargetItemName: null,
    rollingSummary: '',
    lastIntent: 'information',
    decisions: [],
    updatedAt: null,
  };
}

async function loadOperationalConversationState({
  companyId = 'default',
  storeId = null,
  storeName = null,
  sessionId = 'main',
  contactId = '',
  phone = '',
  bypassCache = false,
} = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanSessionId = String(sessionId || 'main').trim() || 'main';
  const cleanContactId = String(contactId || phone || '').trim();
  const cleanPhone = String(phone || '').trim();
  const normalizedStoreId = storeId ? String(storeId).trim() : null;

  const fallback = buildEmptyOperationalState({
    companyId: cleanCompany,
    storeId: normalizedStoreId,
    storeName,
    sessionId: cleanSessionId,
    contactId: cleanContactId,
    phone: cleanPhone,
  });
  if (!cleanContactId) return fallback;

  const cacheKey = buildOperationalCacheKey({
    companyId: cleanCompany,
    storeId: normalizedStoreId,
    sessionId: cleanSessionId,
    contactId: cleanContactId,
  });
  if (!bypassCache && operationalStateCache.has(cacheKey)) {
    return operationalStateCache.get(cacheKey);
  }

  try {
    const res = await query(
      `SELECT contact_id, phone, name, intent, summary, metrics, messages, updated_at
       FROM ai_conversation_memory
       WHERE company_id = $1 AND session_id = $2
         AND (contact_id = $3 OR ($4 <> '' AND phone = $4))
       ORDER BY updated_at DESC NULLS LAST
       LIMIT 1`,
      [cleanCompany, cleanSessionId, cleanContactId, cleanPhone]
    );
    const row = res.rows[0];
    if (!row) return fallback;

    const metrics = typeof row.metrics === 'object' && row.metrics !== null ? row.metrics : {};
    const storedOp = metrics.operationalState;
    if (storedOp && typeof storedOp === 'object') {
      // Strict multi-store isolation: never cross-contaminate operational state across stores
      if (normalizedStoreId && storedOp.storeId && String(storedOp.storeId) !== normalizedStoreId) {
        return fallback;
      }
      const hydrated = {
        ...fallback,
        ...storedOp,
        storeId: normalizedStoreId || storedOp.storeId || null,
        storeName: storeName || storedOp.storeName || null,
        customer: {
          ...fallback.customer,
          ...(storedOp.customer || {}),
          name: storedOp.customer?.name || row.name || fallback.customer.name,
          phone: storedOp.customer?.phone || row.phone || fallback.customer.phone,
        },
        rollingSummary: storedOp.rollingSummary || row.summary || '',
        lastIntent: storedOp.lastIntent || row.intent || 'information',
        messages: Array.isArray(row.messages) ? row.messages : [],
        updatedAt: storedOp.updatedAt || (row.updated_at ? new Date(row.updated_at).toISOString() : null),
      };
      operationalStateCache.set(cacheKey, hydrated);
      return hydrated;
    }

    // Legacy fallback if row exists without operationalState yet
    const commercial = metrics.commercial || {};
    return {
      ...fallback,
      customer: {
        contactId: row.contact_id || cleanContactId,
        phone: row.phone || cleanPhone,
        name: row.name || 'Cliente',
      },
      delivery: {
        mode: null,
        city: commercial.deliveryCity || null,
        neighborhood: commercial.neighborhood || null,
        cep: null,
        address: null,
      },
      payment: { method: commercial.paymentPreference || null, installments: null },
      pendingQuestions: Array.isArray(metrics.pendingQuestions) ? metrics.pendingQuestions : [],
      rollingSummary: row.summary || '',
      lastIntent: row.intent || 'information',
      messages: Array.isArray(row.messages) ? row.messages : [],
    };
  } catch (err) {
    console.warn('[ConversationMemory] loadOperationalConversationState error:', err.message);
    return fallback;
  }
}

async function saveOperationalConversationState({
  companyId = 'default',
  storeId = null,
  storeName = null,
  sessionId = 'main',
  contactId = '',
  phone = '',
  customerName = 'Cliente',
  agentKey = null,
  agentName = null,
  operationalState = null,
  state = null,
  messages = null,
} = {}) {
  const incomingState = operationalState || state || {};
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanSessionId = String(sessionId || 'main').trim() || 'main';
  const cleanContactId = String(contactId || phone || '').trim();
  const cleanPhone = String(phone || contactId || '').trim();
  const normalizedStoreId = storeId ? String(storeId).trim() : (incomingState?.storeId || null);
  if (!cleanContactId) return null;

  const nowIso = new Date().toISOString();
  const mergedState = {
    ...buildEmptyOperationalState({
      companyId: cleanCompany,
      storeId: normalizedStoreId,
      storeName,
      sessionId: cleanSessionId,
      contactId: cleanContactId,
      phone: cleanPhone,
      customerName,
      agentKey,
      agentName,
    }),
    ...incomingState,
    companyId: cleanCompany,
    sessionId: cleanSessionId,
    storeId: normalizedStoreId,
    storeName: storeName || incomingState?.storeName || null,
    agentKey: agentKey || incomingState?.agentKey || null,
    agentName: agentName || incomingState?.agentName || null,
    updatedAt: nowIso,
  };

  let existingMetrics = {};
  let existingMessages = [];
  try {
    const existingRes = await query(
      `SELECT metrics, messages FROM ai_conversation_memory
       WHERE company_id = $1 AND session_id = $2 AND contact_id = $3
       LIMIT 1`,
      [cleanCompany, cleanSessionId, cleanContactId]
    );
    if (existingRes.rows[0]) {
      existingMetrics = typeof existingRes.rows[0].metrics === 'object' && existingRes.rows[0].metrics !== null
        ? existingRes.rows[0].metrics
        : {};
      existingMessages = Array.isArray(existingRes.rows[0].messages) ? existingRes.rows[0].messages : [];
    }
  } catch (_) {}

  const nextMessages = Array.isArray(messages) ? messages.slice(-40) : existingMessages;
  const nextMetrics = {
    ...existingMetrics,
    operationalState: mergedState,
    pendingQuestions: Array.isArray(mergedState.pendingQuestions) ? mergedState.pendingQuestions : [],
    commercial: {
      ...(existingMetrics.commercial || {}),
      activeProduct: mergedState.cartItems?.[0]?.name || existingMetrics.commercial?.activeProduct || null,
      quantity: mergedState.cartItems?.[0]?.quantity || existingMetrics.commercial?.quantity || null,
      deliveryCity: mergedState.delivery?.city || existingMetrics.commercial?.deliveryCity || null,
      neighborhood: mergedState.delivery?.neighborhood || existingMetrics.commercial?.neighborhood || null,
      paymentPreference: mergedState.payment?.method || existingMetrics.commercial?.paymentPreference || null,
    },
  };

  await query(
    `INSERT INTO ai_conversation_memory (
       contact_id, company_id, phone, name, intent, sentiment, session_id,
       tags, summary, metrics, messages, last_updated, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, 'neutral', $6, '{}', $7, $8::jsonb, $9::jsonb, NOW(), NOW(), NOW())
     ON CONFLICT (company_id, session_id, contact_id) DO UPDATE SET
       name = COALESCE(NULLIF(EXCLUDED.name, ''), ai_conversation_memory.name),
       phone = COALESCE(NULLIF(EXCLUDED.phone, ''), ai_conversation_memory.phone),
       intent = EXCLUDED.intent,
       summary = EXCLUDED.summary,
       metrics = EXCLUDED.metrics,
       messages = EXCLUDED.messages,
       last_updated = NOW(),
       updated_at = NOW()`,
    [
      cleanContactId,
      cleanCompany,
      cleanPhone.slice(0, 50),
      String(mergedState.customer?.name || customerName || 'Cliente').slice(0, 255),
      String(mergedState.lastIntent || 'information').slice(0, 100),
      cleanSessionId,
      String(mergedState.rollingSummary || ''),
      JSON.stringify(nextMetrics),
      JSON.stringify(nextMessages),
    ]
  );

  const cacheKey = buildOperationalCacheKey({
    companyId: cleanCompany,
    storeId: normalizedStoreId,
    sessionId: cleanSessionId,
    contactId: cleanContactId,
  });
  operationalStateCache.set(cacheKey, { ...mergedState, messages: nextMessages });
  return mergedState;
}

async function resetOperationalConversationState({ companyId = 'default', sessionId = null, contactId = '' } = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const cleanContactId = String(contactId || '').trim();
  if (!cleanContactId) return false;

  for (const k of Array.from(operationalStateCache.keys())) {
    if (k.startsWith(`${cleanCompany}:`) && k.endsWith(`:${cleanContactId}`)) {
      operationalStateCache.delete(k);
    }
  }

  try {
    if (sessionId) {
      await query(
        `DELETE FROM ai_conversation_memory WHERE company_id = $1 AND session_id = $2 AND contact_id = $3`,
        [cleanCompany, String(sessionId).trim(), cleanContactId]
      );
    } else {
      await query(
        `DELETE FROM ai_conversation_memory WHERE company_id = $1 AND contact_id = $2 AND session_id LIKE 'sandbox:%'`,
        [cleanCompany, cleanContactId]
      );
    }
    return true;
  } catch (err) {
    console.warn('[ConversationMemory] resetOperationalConversationState error:', err.message);
    return false;
  }
}

async function listResumableConversationsForSandbox({
  companyId = 'default',
  storeId = null,
  sessionId = null,
  agentKey = null,
  limit = 15,
} = {}) {
  const cleanCompany = String(companyId || 'default').trim() || 'default';
  const safeLimit = Math.max(1, Math.min(30, Number(limit) || 15));
  const sandboxScope = storeId ? `sandbox:${String(storeId).trim()}` : null;

  const sandboxRes = await query(
    `SELECT contact_id, session_id, summary, intent, metrics, messages, updated_at
     FROM ai_conversation_memory
     WHERE company_id = $1
       AND (($2::text IS NULL AND session_id LIKE 'sandbox:%') OR session_id = $2)
     ORDER BY updated_at DESC NULLS LAST
     LIMIT $3`,
    [cleanCompany, sandboxScope, safeLimit]
  ).catch(() => ({ rows: [] }));

  const sandboxSessions = (sandboxRes.rows || [])
    .filter((r) => !agentKey || !r.metrics?.operationalState?.agentKey || String(r.metrics.operationalState.agentKey).toLowerCase() === String(agentKey).toLowerCase())
    .map((r) => ({
      kind: 'sandbox',
      clientSessionId: r.contact_id,
      sessionId: r.session_id,
      storeId: r.metrics?.operationalState?.storeId || null,
      storeName: r.metrics?.operationalState?.storeName || null,
      agentKey: r.metrics?.operationalState?.agentKey || null,
      cartItemsCount: Array.isArray(r.metrics?.operationalState?.cartItems) ? r.metrics.operationalState.cartItems.length : 0,
      orderTotalCents: r.metrics?.operationalState?.totals?.orderTotalCents || 0,
      messageCount: Array.isArray(r.messages) ? r.messages.length : 0,
      summary: r.summary || r.metrics?.operationalState?.rollingSummary || '',
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    }));

  // Resolve allowed store sessions if storeId is provided
  let allowedSessionIds = sessionId ? [String(sessionId).trim()] : [];
  if (storeId && allowedSessionIds.length === 0) {
    const sessRows = await query(
      `SELECT DISTINCT session_id FROM session_ai_profiles WHERE company_id = $1 AND store_id = $2
       UNION
       SELECT DISTINCT session_id FROM connection_attendant_assignments WHERE company_id = $1 AND store_id = $2`,
      [cleanCompany, String(storeId).trim()]
    ).catch(() => ({ rows: [] }));
    allowedSessionIds = (sessRows.rows || []).map((r) => r.session_id).filter(Boolean);
  }

  let storeConversations = [];
  if (allowedSessionIds.length > 0 || !storeId) {
    const convRes = await query(
      `SELECT c.id, c.session_id, c.last_message, c.funnel_stage, c.last_message_at, l.name, l.phone
       FROM conversations c
       LEFT JOIN leads l ON l.id = c.lead_id AND l.company_id = c.company_id
       WHERE c.company_id = $1
         AND COALESCE(c.remote_jid, '') NOT LIKE '%@g.us'
         AND ($2::text[] IS NULL OR c.session_id = ANY($2::text[]))
       ORDER BY c.last_message_at DESC NULLS LAST
       LIMIT $3`,
      [cleanCompany, allowedSessionIds.length > 0 ? allowedSessionIds : null, safeLimit]
    ).catch(() => ({ rows: [] }));
    storeConversations = (convRes.rows || []).map((c) => ({
      kind: 'whatsapp_conversation',
      conversationId: c.id,
      sessionId: c.session_id,
      name: c.name || c.phone || `Conversa #${c.id}`,
      phone: c.phone || '',
      funnelStage: c.funnel_stage || 'new_lead',
      lastMessage: String(c.last_message || '').slice(0, 120),
      updatedAt: c.last_message_at ? new Date(c.last_message_at).toISOString() : null,
    }));
  }

  return { sandboxSessions, storeConversations };
}

module.exports = {
  MEMORY_CATEGORIES,
  getConversationMemory,
  setCustomerFact,
  extractFactsFromContext,
  normalizeCapacity,
  persistConversationMemory,
  buildContextualPrompt,
  compactConversationHistory,
  buildEmptyOperationalState,
  clearOperationalStateCache,
  loadOperationalConversationState,
  saveOperationalConversationState,
  resetOperationalConversationState,
  listResumableConversationsForSandbox,
};
