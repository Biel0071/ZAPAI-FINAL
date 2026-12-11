const { query } = require('../src/infrastructure/config/database');
const crypto = require('crypto');
const aiAgentService = require('../src/ai/agents/services/aiAgentService');
const agentLearningRepo = require('../src/data/repositories/agentLearningRepository');
const { testProviderConnection } = require('./ai.service');

function getEncryptionKey() {
  const rawKey = process.env.ENCRYPTION_KEY || 'zapai_crm_encryption_secure_key_32bytes_2026';
  return crypto.createHash('sha256').update(rawKey).digest();
}

function decrypt(text) {
  if (!text) return '';
  if (!text.includes(':')) {
    return text;
  }
  const currentKey = getEncryptionKey();
  try {
    const parts = text.split(':');
    const iv = Buffer.from(parts.shift(), 'hex');
    const encryptedText = Buffer.from(parts.join(':'), 'hex');
    const decipher = crypto.createDecipheriv('aes-256-cbc', currentKey, iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch (err) {
    try {
      const legacyKey = crypto.createHash('sha256').update(process.env.JWT_SECRET || 'ZAPFLOW_SECURE_SALT_KEY_2026').digest();
      const parts = text.split(':');
      const iv = Buffer.from(parts.shift(), 'hex');
      const encryptedText = Buffer.from(parts.join(':'), 'hex');
      const decipher = crypto.createDecipheriv('aes-256-cbc', legacyKey, iv);
      let decrypted = decipher.update(encryptedText);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      return decrypted.toString();
    } catch (legacyErr) {
      return '';
    }
  }
}

async function resolveProvider(store, companyId = 'default') {
  try {
    const { rows } = await query(
      `SELECT * FROM provider_keys WHERE tenant_id = $1 AND enabled = TRUE LIMIT 1`,
      [companyId]
    );
    if (rows.length > 0) {
      let mappedProviderId = rows[0].provider.toLowerCase();
      if (mappedProviderId === 'anthropic') mappedProviderId = 'claude';
      if (mappedProviderId === 'google') mappedProviderId = 'gemini';

      return {
        id: mappedProviderId,
        apiKey: decrypt(rows[0].api_key),
        model: rows[0].model,
        active: true
      };
    }
  } catch {}

  const providers = store?.aiConfig?.advancedAISettings?.providers || [];
  const providerObj = providers.find((item) => item.active) || providers[0];
  if (providerObj) {
    return {
      id: providerObj.id,
      apiKey: providerObj.apiKey,
      model: providerObj.model,
      active: providerObj.active
    };
  }
  return null;
}

async function detectUnansweredQuestions(agentKey, companyId = 'default', options = {}) {
  await aiAgentService.listAgents(companyId);
  const agent = aiAgentService.getAgentsSync(companyId).find(a => a.key === agentKey);
  if (!agent) return 0;
  
  const agentName = agent.name;
  
  // Verifica se há mensagens nos últimos 15 dias; se não houver (ex.: sistema reativado), varre histórico completo
  const recentCountRes = await query(
    `SELECT COUNT(*)::int as count FROM messages WHERE timestamp >= NOW() - INTERVAL '15 days'`
  ).catch(() => ({ rows: [{ count: 0 }] }));
  const hasRecent = (recentCountRes.rows[0]?.count || 0) > 0;
  const timeFilter = hasRecent && !options.scanAll ? "AND m.timestamp >= NOW() - INTERVAL '15 days'" : "";

  const result = await query(
    `
      SELECT m.id, m.conversation_id, COALESCE(m.content, m.text, '') AS content, m.from_me, m.timestamp,
             l.phone, l.name as lead_name
      FROM messages m
      INNER JOIN conversations conv ON conv.id = m.conversation_id
      INNER JOIN leads l ON l.id = conv.lead_id
      WHERE conv.company_id = $2
        AND (conv.agent_name = $1 OR conv.agent_name IS NULL)
        ${timeFilter}
      ORDER BY m.conversation_id, m.timestamp ASC
      LIMIT 1000
    `,
    [agentName, companyId]
  );
  
  const messages = result.rows;
  const uncertaintyPatterns = [
    /não tenho essa informação/i,
    /não sei informar/i,
    /vou verificar/i,
    /entre em contato/i,
    /não posso ajudar com isso/i,
    /infelizmente não/i,
    /não disponho dessa informação/i,
    /preciso consultar/i,
    /não tive acesso/i,
    /não tenho acesso/i,
  ];
  
  let createdCount = 0;
  
  for (let i = 1; i < messages.length; i++) {
    const currentMsg = messages[i];
    const prevMsg = messages[i - 1];
    
    if (
      currentMsg.from_me && 
      !prevMsg.from_me && 
      currentMsg.conversation_id === prevMsg.conversation_id
    ) {
      const replyText = currentMsg.content || '';
      const isUncertain = uncertaintyPatterns.some(p => p.test(replyText));
      
      if (isUncertain) {
        const questionText = (prevMsg.content || '').trim();
        if (questionText.length > 5 && questionText.length < 500) {
          const existing = await query(
            `
              SELECT id FROM agent_learning_events 
              WHERE agent_key = $1 AND customer_question = $2 AND company_id = $3
              LIMIT 1
            `,
            [agentKey, questionText, companyId]
          );
          
          if (existing.rows.length === 0) {
            await agentLearningRepo.createLearningEvent({
              agentKey,
              eventType: 'unanswered',
              customerQuestion: questionText,
              aiResponse: replyText,
              contactPhone: prevMsg.phone,
              contactName: prevMsg.lead_name,
              conversationId: currentMsg.conversation_id,
              companyId,
            });
            createdCount++;
          }
        }
      }
    }
  }
  
  return createdCount;
}

async function refineWholeAgent(agentKey, userInstruction, store, companyId = 'default') {
  await aiAgentService.listAgents(companyId);
  const agent = aiAgentService.getAgentsSync(companyId).find(a => a.key === agentKey);
  if (!agent) {
    throw new Error('Atendente não encontrado.');
  }
  
  const pendingEvents = await agentLearningRepo.getPendingEvents(agentKey, companyId, 5);
  const history = await agentLearningRepo.getEvolutionHistory(agentKey, companyId, 5);
  
  const provider = await resolveProvider(store, companyId);
  if (!provider) {
    throw new Error('Nenhum provedor de IA ativo configurado para evolução do atendente.');
  }
  
  const currentFields = {
    name: agent.name,
    personality: agent.personality,
    objective: agent.objective,
    sector: agent.sector,
    rules: agent.rules,
    company: agent.company,
    companyDescription: agent.companyDescription,
    products: agent.products,
    services: agent.services,
    faq: agent.faq,
    policies: agent.policies,
    tone: agent.tone,
    responseStyle: agent.responseStyle,
    temperature: agent.temperature,
    maxWords: agent.maxWords,
    delayProfile: agent.delayProfile,
    typingDelayProfile: agent.typingDelayProfile,
    memory: agent.memory,
    escalationTriggers: agent.escalationTriggers,
    hours: agent.hours,
  };
  
  const pendingText = pendingEvents.map((e, index) => `${index + 1}. Pergunta: "${e.customer_question}" | IA: "${e.ai_response || ''}"`).join('\n') || 'Nenhuma pergunta pendente.';
  const historyText = history.map((h) => `- Alteração em ${h.created_at.toISOString().split('T')[0]}: ${h.source_description}`).join('\n') || 'Nenhum histórico recente.';

  let graphInsightsText = '';
  try {
    const agentMemoryGraphService = require('./agentMemoryGraphService');
    const insights = await agentMemoryGraphService.extractInsightsForEvolution({ agentKey, companyId, limit: 10 });
    const parts = [];
    if (insights.topObjections?.length) {
      parts.push(`- Objeções recorrentes no grafo: ${insights.topObjections.map(o => `${o.label} (${o.weight}x)`).join(', ')}`);
    }
    if (insights.topTopics?.length) {
      parts.push(`- Tópicos mais frequentes: ${insights.topTopics.map(t => `${t.label} (${t.weight}x)`).join(', ')}`);
    }
    if (insights.topProducts?.length) {
      parts.push(`- Produtos com maior procura: ${insights.topProducts.map(p => `${p.label} (${p.weight}x)`).join(', ')}`);
    }
    if (insights.customerPreferences?.length) {
      parts.push(`- Preferências observadas: ${insights.customerPreferences.map(p => p.label).join(', ')}`);
    }
    if (insights.customerHabits?.length) {
      parts.push(`- Hábitos de comunicação: ${insights.customerHabits.map(h => h.label).join(', ')}`);
    }
    if (parts.length) {
      graphInsightsText = `\nINSIGHTS COGNITIVOS DO GRAFO DE MEMÓRIA ATIVA:\n${parts.join('\n')}\n`;
    }
  } catch (_) {}

  const refPrompt = `Você é um especialista em configuração de atendentes virtuais de WhatsApp.

CONFIGURAÇÃO ATUAL DO ATENDENTE:
\`\`\`json
${JSON.stringify(currentFields, null, 2)}
\`\`\`

PERGUNTAS QUE O ATENDENTE NÃO SOUBE RESPONDER RECENTEMENTE:
${pendingText}

ÚLTIMAS EVOLUÇÕES APLICADAS:
${historyText}
${graphInsightsText}
INSTRUÇÃO DO DONO DA CONTA (O que ensinar ou alterar no atendente):
"${userInstruction}"

TAREFA:
Analise a instrução do dono e determine quais campos do atendente precisam ser alterados, adicionados ou expandidos. 
Responda APENAS com um bloco de código JSON válido contendo a seguinte estrutura:
{
  "changes": {
    "NOME_DO_CAMPO": {
      "action": "update" ou "append" ou "replace",
      "value": "o novo valor do campo"
    }
  },
  "reasoning": "Breve explicação das mudanças efetuadas",
  "suggestions": ["sugestão adicional 1", "sugestão adicional 2"]
}

REGRAS CRÍTICAS:
1. Retorne APENAS o JSON válido. Não inclua texto introdutório, explicações fora do JSON ou blocos Markdown extras.
2. Campos disponiveis: personality, rules, faq, products, services, memory, company, companyDescription, objective, sector, policies, tone, responseStyle, temperature, maxWords, delayProfile, typingDelayProfile, escalationTriggers, hours.
3. Se o dono informa um novo produto ou preço, use action "append" no campo "products" (adicionando os dados ao fim do campo atual de forma limpa).
4. Se o dono ensina uma nova dúvida/resposta, adicione no formato de Q&A (Pergunta/Resposta) usando action "append" no campo "faq".
5. Se o dono solicita uma alteração de comportamento geral, reescreva ou adicione ao campo "rules" (append/update) ou "personality" (update).
6. Se a ação for "append", o "value" que você retornar DEVE ser apenas o conteúdo adicional a ser acrescentado, não o campo inteiro. Se a ação for "update", será a substituição completa daquele campo.
7. Para deixar o atendente mais tranquilo ou mais falante, combine tone, personality, responseStyle, temperature e maxWords de forma coerente.
8. delayProfile e typingDelayProfile devem ser objetos { minMs, maxMs }, em milissegundos, quando a instrucao pedir respostas mais rapidas ou lentas.
9. Mantenha as alteracoes em portugues brasileiro natural.`;

  const result = await testProviderConnection(provider, {
    model: provider.model,
    message: 'Execute a análise e retorne o JSON com as alterações propostas.',
    prompt: refPrompt,
    maxTokens: 2500,
    temperature: 0.2,
    timeoutMs: 40000,
  });
  
  if (!result.ok) {
    throw new Error(result.error || 'Falha ao conectar com o provedor de IA.');
  }
  
  let responseText = result.response.trim();
  if (responseText.startsWith('```json')) {
    responseText = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
  } else if (responseText.startsWith('```')) {
    responseText = responseText.replace(/```/g, '').trim();
  }
  
  try {
    const parsed = JSON.parse(responseText);
    return {
      changes: parsed.changes || {},
      reasoning: parsed.reasoning || '',
      suggestions: parsed.suggestions || [],
      currentAgent: currentFields,
    };
  } catch (err) {
    console.error('Failed to parse AI refiner response:', responseText);
    throw new Error('A resposta da IA não pôde ser lida como um JSON válido.');
  }
}

async function applyAgentChanges(agentKey, changes, sourceDescription, changeType = 'prompt_refinement', companyId = 'default') {
  await aiAgentService.listAgents(companyId);
  const agent = aiAgentService.getAgentsSync(companyId).find((item) => item.key === agentKey);
  if (!agent) throw new Error('Atendente nao encontrado.');

  const allowedFields = new Set([
    'personality', 'rules', 'faq', 'products', 'services', 'memory', 'company',
    'companyDescription', 'objective', 'sector', 'policies', 'tone', 'responseStyle',
    'temperature', 'maxWords', 'delayProfile', 'typingDelayProfile',
    'escalationTriggers', 'hours',
  ]);
  const appendableFields = new Set(['rules', 'faq', 'products', 'services', 'memory', 'policies']);
  const normalizeDelayProfile = (value, fallback) => {
    const candidate = value && typeof value === 'object' ? value : {};
    const minMs = Math.max(0, Math.min(120000, Number(candidate.minMs ?? fallback?.minMs) || 0));
    const maxMs = Math.max(minMs, Math.min(120000, Number(candidate.maxMs ?? fallback?.maxMs) || minMs));
    return { minMs, maxMs };
  };
  const normalizeValue = (field, value) => {
    if (field === 'temperature') return Math.max(0, Math.min(2, Number(value) || 0));
    if (field === 'maxWords') return Math.max(0, Math.min(2000, Math.round(Number(value) || 0)));
    if (field === 'delayProfile' || field === 'typingDelayProfile') return normalizeDelayProfile(value, agent[field]);
    if (field === 'escalationTriggers') {
      const entries = Array.isArray(value) ? value : String(value || '').split(/[\n,;]/);
      return Array.from(new Set(entries.map((entry) => String(entry).trim()).filter(Boolean))).slice(0, 100);
    }
    return String(value ?? '').trim();
  };

  const fieldsChanged = {};
  const updatedPayload = { ...agent };
  for (const [field, rawChange] of Object.entries(changes || {})) {
    if (!allowedFields.has(field) || !rawChange || typeof rawChange !== 'object') continue;
    const beforeValue = agent[field] ?? '';
    const normalizedValue = normalizeValue(field, rawChange.value);
    const shouldAppend = rawChange.action === 'append' && appendableFields.has(field);
    const afterValue = shouldAppend && String(normalizedValue).trim()
      ? (String(beforeValue).trim() ? `${String(beforeValue).trim()}\n\n${normalizedValue}` : normalizedValue)
      : normalizedValue;
    updatedPayload[field] = afterValue;
    fieldsChanged[field] = { before: beforeValue, after: afterValue };
  }

  if (Object.keys(fieldsChanged).length === 0) {
    throw new Error('Nenhum ajuste valido foi proposto para o atendente.');
  }

  await aiAgentService.updateAgent(agentKey, updatedPayload, companyId);
  await agentLearningRepo.createEvolutionLog({
    agentKey,
    changeType,
    sourceDescription,
    fieldsChanged,
    companyId,
  });
  return updatedPayload;
}
async function learnFromAnswer(eventId, humanAnswer, store, companyId = 'default', category = 'faq') {
  const cleanCompany = String(companyId || '').trim();
  const answer = String(humanAnswer || '').trim();
  category = String(category || 'faq').trim().toLowerCase();
  const allowedCategories = new Set(['faq', 'rules', 'products', 'memory']);
  if (!cleanCompany) throw Object.assign(new Error('Empresa não identificada.'), { status: 401 });
  if (!answer || answer.length > 12000) throw Object.assign(new Error('A resposta está vazia ou excede o limite.'), { status: 400 });
  if (!allowedCategories.has(category)) throw Object.assign(new Error('Categoria de conhecimento inválida.'), { status: 400 });

  const result = await query(
    `SELECT e.*, p.store_id
       FROM agent_learning_events e
       LEFT JOIN conversations c ON c.company_id=e.company_id AND c.id::text=e.conversation_id
       LEFT JOIN session_ai_profiles p ON p.company_id=c.company_id AND p.session_id=c.session_id
      WHERE e.id = $1 AND e.company_id = $2 LIMIT 1`,
    [eventId, cleanCompany]
  );
  if (result.rows.length === 0) {
      throw Object.assign(new Error('Evento de aprendizado não encontrado.'), { status: 404 });
  }
  
  const event = result.rows[0];
  if (event.status === 'applied') throw Object.assign(new Error('Este aprendizado já foi aplicado.'), { status: 409 });
  const agentKey = event.agent_key;
  
  await aiAgentService.listAgents(companyId);
  const agent = aiAgentService.getAgentsSync(companyId).find(a => a.key === agentKey);
  if (!agent) {
    throw new Error('Atendente associado não encontrado.');
  }
  
  const storeId = event.store_id || agent.storeId || null;
  if (!storeId) throw Object.assign(new Error('Vincule a conversa a uma loja antes de salvar conhecimento comercial.'), { status: 409 });
  const formattedContent = category === 'faq'
    ? `Pergunta: ${String(event.customer_question || '').trim()}\nResposta: ${answer}`
    : answer;
  const marker = `[Aprendizado ${category.toUpperCase()} #${eventId}]`;
  const block = `${marker}\n${formattedContent}`;
  const saved = await query(
    `WITH eligible AS (
       SELECT id FROM agent_learning_events
        WHERE id=$1 AND company_id=$2 AND status IN ('pending','answered') FOR UPDATE
     ), updated_store AS (
       UPDATE ai_stores s
          SET knowledge = CASE WHEN POSITION($4 IN COALESCE(s.knowledge,'')) > 0 THEN s.knowledge
                               ELSE CONCAT_WS(E'\\n\\n', NULLIF(s.knowledge,''), $5) END
         FROM eligible e WHERE s.company_id=$2 AND s.id=$3
       RETURNING s.id
     )
     UPDATE agent_learning_events e
        SET human_answer=$6, status='applied', applied_to_field=$7, resolved_at=NOW()
      WHERE e.id=$1 AND e.company_id=$2 AND EXISTS (SELECT 1 FROM updated_store)
      RETURNING e.id`,
    [eventId, cleanCompany, String(storeId), marker, block, answer, category]
  );
  if (!saved.rows?.length) throw Object.assign(new Error('Não foi possível salvar o aprendizado. Atualize a fila e tente novamente.'), { status: 409 });
  return { targetField: category, formattedContent, storeId: String(storeId) };
}

async function previewLearningAnswer(eventId, humanAnswer, category, companyId, store, userId = 'unknown') {
  const cleanCompany = String(companyId || '').trim();
  const answer = String(humanAnswer || '').trim();
  const allowedCategories = new Set(['faq', 'rules', 'products', 'memory']);
  if (!cleanCompany) throw Object.assign(new Error('Empresa não identificada.'), { status: 401 });
  if (!answer || answer.length > 12000) throw Object.assign(new Error('Digite uma resposta válida para gerar a prévia.'), { status: 400 });
  if (!allowedCategories.has(String(category || '').toLowerCase())) throw Object.assign(new Error('Categoria de conhecimento inválida.'), { status: 400 });
  const result = await query(
    `SELECT id, company_id, agent_key, customer_question FROM agent_learning_events WHERE id=$1 AND company_id=$2 LIMIT 1`,
    [eventId, cleanCompany]
  );
  const event = result.rows[0];
  if (!event) throw Object.assign(new Error('Evento de aprendizado não encontrado.'), { status: 404 });
  await aiAgentService.listAgents(cleanCompany);
  const agent = aiAgentService.getAgentsSync(cleanCompany).find(item => item.key === event.agent_key);
  if (!agent) throw Object.assign(new Error('Atendente associado não encontrado.'), { status: 404 });
  const { testAIConnection } = require('./ai.service');
  const guidance = `\n\nInstrução em revisão do responsável da loja (${String(category).toUpperCase()}): ${answer}\nUse esta instrução para responder ao cliente com naturalidade. Esta é apenas uma prévia; não grave nem envie mensagens.`;
  const previewAgent = { ...agent, rules: [agent.rules, guidance].filter(Boolean).join('\n') };
  const response = await testAIConnection({
    store,
    companyId: cleanCompany,
    agentKey: agent.key,
    agent: previewAgent,
    message: event.customer_question,
    history: [],
    timeoutMs: 45000,
  });
  if (!response.ok) throw Object.assign(new Error(response.error || 'Não foi possível gerar a prévia.'), { status: 502 });
  await require('./aiLogService').saveLogEntry({
    companyId: cleanCompany,
    userId,
    functionName: 'learning_preview',
    algorithmName: agent.key,
    messageSent: event.customer_question,
    messageReceived: response.response,
    provider: response.provider,
    model: response.model,
    promptTokens: response.promptTokens,
    completionTokens: response.completionTokens,
    totalTokens: response.totalTokens,
  }, store).catch(() => {});
  return { response: response.response, provider: response.provider, model: response.model };
}

const conversationEvolutionService = require('./conversationEvolutionService');

module.exports = {
  detectUnansweredQuestions,
  refineWholeAgent,
  applyAgentChanges,
  learnFromAnswer,
  previewLearningAnswer,
  conversationEvolutionService,
  evaluateConversationMilestones: conversationEvolutionService.evaluateConversationMilestones,
  scoreConversationAndPersist: conversationEvolutionService.scoreConversationAndPersist,
  getConversationScores: conversationEvolutionService.getConversationScores,
};

