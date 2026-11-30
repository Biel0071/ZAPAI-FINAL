/**
 * Evolutionary AI — Layer 2: Customer Structured Memory (Memória do Cliente)
 *
 * Keeps track of customer state, quoted items, location, and negotiation status
 * across all conversations to eliminate redundant questions.
 */

const { Pool } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

const connectionString = process.env.DATABASE_URL || 'postgresql://zapai:zapai_password@localhost:5432/zapai_crm';
const pool = new Pool({ connectionString });

function requireCompanyContext(companyId) {
  const cleanCompany = String(companyId ?? '').trim();
  if (!cleanCompany) {
    const error = new Error('Empresa obrigatória para acessar a memória do cliente.');
    error.code = 'COMPANY_CONTEXT_REQUIRED';
    error.status = 401;
    throw error;
  }
  return cleanCompany;
}

class CustomerMemoryEngine {
  constructor(dbPool = pool) {
    this.pool = dbPool;
  }

  /**
   * Load all customer context from ai_context, ai_conversation_memory, and conversations
   */
  async loadCustomerContext({ companyId, phone = '', conversationId = null } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    const cleanPhone = String(phone || '').replace(/\D/g, '');

    const context = {
      phone: cleanPhone,
      conversationId,
      name: 'Cliente',
      neighborhood: null,
      city: null,
      quotedProducts: [],
      stage: 'initial',
      leadTemperature: 'warm',
      leadIntent: null,
      paymentPreference: null,
      previousObjections: [],
      lastInteractionSummary: null,
    };

    if (!cleanPhone && !conversationId) {
      return context;
    }

    try {
      // 1. Query ai_context
      const aiContextRes = await this.pool.query(
        `SELECT lead_temperature, lead_intent, next_action, tone, last_ai_reply, context_json
         FROM ai_context
         WHERE company_id = $1 AND (chat_id = $2 OR chat_id = $3)
         ORDER BY updated_at DESC LIMIT 1`,
        [cleanCompany, cleanPhone, String(conversationId || '')]
      );

      if (aiContextRes.rows.length > 0) {
        const row = aiContextRes.rows[0];
        context.leadTemperature = row.lead_temperature || context.leadTemperature;
        context.leadIntent = row.lead_intent || context.leadIntent;
        const cJson = row.context_json || {};
        if (cJson.customerName || cJson.name) context.name = cJson.customerName || cJson.name;
        if (cJson.neighborhood) context.neighborhood = cJson.neighborhood;
        if (cJson.address) context.address = cJson.address;
        if (cJson.quantity) context.quantity = cJson.quantity;
        if (cJson.urgency) context.urgency = cJson.urgency;
        if (cJson.objection) context.objection = cJson.objection;
        if (cJson.city) context.city = cJson.city;
        if (cJson.quotedProducts || cJson.quotedItems) {
          const raw = cJson.quotedProducts || cJson.quotedItems;
          context.quotedProducts = Array.isArray(raw)
            ? raw.map(i => typeof i === 'string' ? i : (i.item || i.name || JSON.stringify(i)))
            : [String(raw)];
        }
        if (cJson.paymentPreference) context.paymentPreference = cJson.paymentPreference;
        if (cJson.capacity) context.capacity = cJson.capacity;
        if (cJson.product && !context.quotedProducts.includes(cJson.product)) {
          context.quotedProducts.push(cJson.product);
        }
      }

      // 2. Query ai_conversation_memory
      const memRes = await this.pool.query(
        `SELECT name, intent, summary, tags, metrics, messages
         FROM ai_conversation_memory
         WHERE company_id = $1 AND (phone = $2 OR contact_id = $2 OR contact_id = $3)
         ORDER BY last_updated DESC LIMIT 1`,
        [cleanCompany, cleanPhone, String(conversationId || '')]
      );

      if (memRes.rows.length > 0) {
        const row = memRes.rows[0];
        if (row.name && row.name !== 'Cliente') context.name = row.name;
        context.leadIntent = context.leadIntent || row.intent;
        context.lastInteractionSummary = row.summary;
        if (row.metrics && row.metrics.products) {
          context.quotedProducts = [...new Set([...context.quotedProducts, ...row.metrics.products])];
        }
      }

      const safeConvId = (conversationId && !isNaN(conversationId) && Number(conversationId) <= 2147483647 && Number(conversationId) > 0)
        ? Number(conversationId)
        : -1;

      // 3. Query conversations table
      const convRes = await this.pool.query(
        `SELECT *
         FROM conversations
         WHERE company_id = $1 AND (session_id = $2 OR remote_jid ILIKE $3 OR id = $4)
         ORDER BY updated_at DESC LIMIT 1`,
        [cleanCompany, cleanPhone, `%${cleanPhone}%`, safeConvId]
      );

      if (convRes.rows.length > 0) {
        const row = convRes.rows[0];
        context.conversationId = row.id;
        context.stage = row.funnel_stage || context.stage;
        context.leadTemperature = row.lead_temperature || context.leadTemperature;
        const mem = row.memory_json || row.metadata || row.context || {};
        if (mem.neighborhood && !context.neighborhood) context.neighborhood = mem.neighborhood;
        if (mem.city && !context.city) context.city = mem.city;
        if (mem.quotedProducts) {
          context.quotedProducts = [...new Set([...context.quotedProducts, ...(Array.isArray(mem.quotedProducts) ? mem.quotedProducts : [mem.quotedProducts])])];
        }
      }
    } catch (err) {
      console.error('[CustomerMemoryEngine] loadCustomerContext error:', err.message);
    }

    try {
      const { buildLeadAlgorithm } = require('../../../services/leadAnalyzer');
      context.leadAlgorithm = buildLeadAlgorithm(context.lastInteractionSummary || '', [], {
        funnel_stage: context.stage,
        lead_temperature: context.leadTemperature,
        lead_intent: context.leadIntent,
        name: context.name,
        phone: context.phone,
        summary: context.lastInteractionSummary,
      });
    } catch (_) {}

    return context;
  }

  /**
   * Synchronously extract customer facts from message text without DB roundtrip
   */
  extractFactsLocally(messageText = '') {
    if (!messageText || typeof messageText !== 'string') return {};
    const text = messageText.toLowerCase();
    const facts = {};

    // Detect neighborhood / location
    const neighborhoodMatch = text.match(/(?:moro no|sou do|bairro|entrega no|fica no|em)\s+([a-záéíóúâêîôûãõç\s]{3,25})/i);
    if (neighborhoodMatch && neighborhoodMatch[1]) {
      const candidate = neighborhoodMatch[1].trim();
      if (!candidate.includes('obrigad') && !candidate.includes('qual') && !candidate.includes('quanto')) {
        facts.neighborhood = candidate.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
      }
    }

    // Detect product interest
    if (text.includes('churrasqueira') || text.includes('trio')) {
      facts.product = 'Churrasqueira Trio';
    } else if (text.includes('tijolo') || text.includes('milheiro')) {
      facts.product = 'Tijolo 8 Furos (Milheiro)';
    } else if (text.includes('cimento')) {
      facts.product = 'Cimento CP II 50kg';
    } else if (text.includes('caixa d') || text.includes('caixa dagua') || text.includes('litros') || text.includes('reservatorio')) {
      facts.product = "Caixa d'água";
    }

    // Normalized capacity (10.000L, 5.000L, 3.000L, 1.000L, 500L, etc.)
    const convMemEngine = require('../../../services/conversationMemoryEngine');
    const cap = convMemEngine.normalizeCapacity(text);
    if (cap) {
      facts.capacity = cap;
      if (!facts.product) facts.product = "Caixa d'água";
    }

    // Detect customer declared name (e.g. "me chamo Marcos", "sou o Roberto", "aqui é a Claudia")
    const nameMatch = text.match(/(?:meu nome [ée]|me chamo|sou o|sou a|aqui [ée] o|aqui [ée] a|pode chamar de)\s+([a-záéíóúâêîôûãõç]{3,20})/i);
    if (nameMatch && nameMatch[1]) {
      const candidateName = nameMatch[1].trim();
      const forbidden = ['cliente', 'quanto', 'amigo', 'amiga', 'preco', 'preço', 'deposito', 'loja', 'entrega'];
      if (!forbidden.includes(candidateName.toLowerCase())) {
        facts.customerName = candidateName.charAt(0).toUpperCase() + candidateName.slice(1).toLowerCase();
      }
    }

    // Detect material quantity (e.g. "2 milheiros", "50 sacos", "3 caixas", "10 barras")
    const qtyMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(milheiros?|sacos?|barras?|metros?|m[²³]|latas?|pe[çc]as?|unidades?|caixas?|baldes?)/i);
    if (qtyMatch) {
      facts.quantity = `${qtyMatch[1]} ${qtyMatch[2].toLowerCase()}`;
    }

    // Detect street address
    const addressMatch = messageText.match(/(?:rua|av\.?|avenida|travessa|alameda|rodovia)\s+[a-záéíóúâêîôûãõç\d\s,.-]{4,40}/i);
    if (addressMatch && addressMatch[0]) {
      const candAddr = addressMatch[0].replace(/,\s*(?:bairro|cidade).*$/i, '').trim();
      if (!candAddr.toLowerCase().includes('quanto') && !candAddr.toLowerCase().includes('qual')) {
        facts.address = candAddr;
      }
    }

    // Detect urgency
    if (/(urgente|pra hoje|para hoje|amanh[ãa]|obra parada|concretagem|hoje cedo|preciso rapido)/i.test(text)) {
      facts.urgency = 'Alta Urgência (Hoje/Amanhã)';
    }

    // Detect objections
    if (/(vou pensar|depois vejo|falar com (?:meu|minha) (?:esposa|marido|pedreiro|mestre|engenheiro)|achei caro|muito caro|desconto)/i.test(text)) {
      facts.objection = text.includes('pensar') ? 'Pediu tempo para pensar' : (text.includes('caro') ? 'Sensível a preço / solicitou desconto' : 'Consultando terceiro antes de fechar');
    }

    // Detect payment preference
    if (text.includes('pix')) {
      facts.paymentPreference = 'PIX';
    } else if (text.includes('cartao') || text.includes('cartão') || text.includes('parcel')) {
      facts.paymentPreference = 'Cartão de Crédito';
    }

    return facts;
  }

  /**
   * Shared tenant-scoped upsert helper for ai_context.
   */
  async upsertAiContextFacts(companyId, chatId, facts = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    const safeChatId = String(chatId || 'unknown').trim() || 'unknown';
    const serialized = JSON.stringify(facts || {});
    try {
      await this.pool.query(
        `INSERT INTO ai_context (chat_id, company_id, context_json, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (company_id, chat_id) DO UPDATE SET
           context_json = COALESCE(ai_context.context_json, '{}'::jsonb) || $3::jsonb,
           updated_at = NOW()`,
        [safeChatId, cleanCompany, serialized]
      );
    } catch (err) {
      const updated = await this.pool.query(
        `UPDATE ai_context
         SET context_json = COALESCE(context_json, '{}'::jsonb) || $1::jsonb, updated_at = NOW()
         WHERE company_id = $2 AND chat_id = $3`,
        [serialized, cleanCompany, safeChatId]
      );
      if (updated.rowCount === 0) {
        await this.pool.query(
          `INSERT INTO ai_context (chat_id, company_id, context_json, updated_at)
           VALUES ($1, $2, $3, NOW())`,
          [safeChatId, cleanCompany, serialized]
        ).catch(() => {});
      }
    }
  }

  /**
   * Extract new customer facts from message text and update PostgreSQL
   */
  async extractAndSaveFacts({ companyId, phone = '', conversationId = null, messageText = '' } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    if (!messageText) return;
    const cleanPhone = String(phone || '').replace(/\D/g, '');

    const facts = this.extractFactsLocally(messageText);
    if (Object.keys(facts).length === 0) return;

    try {
      await this.upsertAiContextFacts(cleanCompany, cleanPhone || String(conversationId || 'unknown'), facts);
    } catch (innerErr) {
      console.warn('[CustomerMemoryEngine] extractAndSaveFacts warning:', innerErr.message);
    }
  }

  /**
   * Save explicit customer facts directly to PostgreSQL
   */
  async saveCustomerFacts({ companyId, phone = '', conversationId = null, facts = {} } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const chatId = cleanPhone || String(conversationId || 'unknown');

    try {
      await this.upsertAiContextFacts(cleanCompany, chatId, facts);
    } catch (innerErr) {
      console.warn('[CustomerMemoryEngine] saveCustomerFacts warning:', innerErr.message);
    }
  }

  /**
   * Compiles the Layer 2 customer memory prompt section
   */
  compileCustomerMemoryPrompt(context = {}) {
    let prompt = `### [CAMADA 2: MEMÓRIA DO CLIENTE - CONTEXTO HISTÓRICO]
- Nome: ${context.name || 'Cliente'}
- Estágio da Negociação: ${context.stage || 'Em andamento'} (Temperatura: ${context.leadTemperature || 'Morno'})`;

    if (context.neighborhood) {
      prompt += `\n- 📍 Localização/Bairro: ${context.neighborhood} (JÁ CONHECIDO - NÃO pergunte o bairro novamente!)`;
    }
    if (context.address) {
      prompt += `\n- 🏠 Endereço de Entrega: ${context.address} (JÁ FORNECIDO - confirme apenas no fechamento!)`;
    }
    if (context.city) {
      prompt += `\n- Cidade: ${context.city}`;
    }
    if (context.quotedProducts && context.quotedProducts.length > 0) {
      prompt += `\n- Itens cotados/interesse: ${context.quotedProducts.join(', ')}`;
    }
    if (context.quantity) {
      prompt += `\n- 📦 Quantidade Informada: ${context.quantity} (JÁ INFORMADA - NÃO pergunte a quantidade novamente!)`;
    }
    if (context.capacity) {
      prompt += `\n- Capacidade/Medida: ${context.capacity} (JÁ INFORMADA - NÃO pergunte o tamanho novamente!)`;
    }
    if (context.paymentPreference) {
      prompt += `\n- Preferência de Pagamento: ${context.paymentPreference} (JÁ INFORMADA - NÃO pergunte forma de pagamento novamente!)`;
    }
    if (context.urgency) {
      prompt += `\n- ⚡ Urgência da Obra: ${context.urgency} (Acelere a rota de entrega!)`;
    }
    if (context.objection) {
      prompt += `\n- 💡 Objeção / Situação do Lead: ${context.objection} (Acolha com empatia sem pressionar!)`;
    }
    if (context.lastInteractionSummary) {
      prompt += `\n- Resumo de interações anteriores: ${context.lastInteractionSummary}`;
    }
    if (context.leadAlgorithm) {
      prompt += `\n- ALGORITMO ESPECÍFICO DO CLIENTE: [${context.leadAlgorithm.algorithmCode} - ${context.leadAlgorithm.algorithmName}]`;
      prompt += `\n  * Perfil: ${context.leadAlgorithm.styleLabel} (${context.leadAlgorithm.conversationStyle})`;
      if (context.leadAlgorithm.customerArchetypeLabel) {
        prompt += `\n  * Arquétipo do Comprador: ${context.leadAlgorithm.customerArchetypeLabel} (${context.leadAlgorithm.customerArchetype})`;
        prompt += `\n  * Conduta Recomendada: ${context.leadAlgorithm.archetypeGuidance}`;
      }
      prompt += `\n  * Regra da Loja: ${context.leadAlgorithm.storeStandardRule}`;
      prompt += `\n  * Diretriz Estrita Anti-Delírio: ${context.leadAlgorithm.directive}`;
    }

    prompt += '\n\n';
    return prompt;
  }
}

module.exports = new CustomerMemoryEngine();
module.exports.CustomerMemoryEngine = CustomerMemoryEngine;
