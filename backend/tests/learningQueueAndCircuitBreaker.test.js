'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const aiAntiRepetitionService = require('../services/aiAntiRepetitionService');

test.after(async () => {
  try {
    const exp = require('../src/ai/evolutionary/experienceEngine');
    if (exp?.pool?.end) await exp.pool.end();
  } catch (_) {}
  try {
    const db = require('../src/infrastructure/config/database');
    if (typeof db.closeDatabase === 'function') await db.closeDatabase();
    else if (db.pool && typeof db.pool.end === 'function') await db.pool.end();
  } catch (_) {}
});

test('aiAntiRepetitionService: trips unknown_catalog_item when catalogAnalysis flags uncataloged quote even if LLM tries to answer', () => {
  const evalResult = aiAntiRepetitionService.evaluateCandidateReply({
    candidateReply: 'Uma betoneira custa cerca de R$ 1.800,00.',
    recentBotReplies: [{ text: 'Olá! Como posso ajudar?' }],
    customerMessage: 'Quanto custa uma betoneira?',
    catalogAnalysis: {
      isUnknownCatalogRequest: true,
      missingItems: ['betoneira'],
      matchedItems: [],
      ambiguousMatches: [],
    },
  });

  assert.equal(evalResult.valid, false);
  assert.equal(evalResult.circuitBreakerTriggered, true);
  assert.equal(evalResult.circuitBreakerReason, 'unknown_catalog_item');
  assert.equal(evalResult.needsHuman, true);
  assert.equal(evalResult.missingCatalogItem, 'betoneira');
  assert.equal(evalResult.handoffReply, aiAntiRepetitionService.GRACEFUL_HANDOFF_MESSAGE);
});

test('aiAntiRepetitionService: does NOT falsely trip unknown_answer when store only has Instagram for site+Instagram inquiry', () => {
  const evalResult = aiAntiRepetitionService.evaluateCandidateReply({
    candidateReply: 'Ainda não temos site próprio, mas você pode ver tudo no nosso Instagram oficial: https://www.instagram.com/minhaloja/',
    recentBotReplies: [{ text: 'Olá! Como posso ajudar?' }],
    customerMessage: 'Vocês têm site e Instagram?',
    catalogAnalysis: {
      isUnknownCatalogRequest: false,
      missingItems: [],
      matchedItems: [],
      ambiguousMatches: [],
    },
  });

  assert.equal(evalResult.valid, true);
  assert.equal(evalResult.circuitBreakerTriggered, false);
});

test('agentLearningRepository: enforces company_id scope, idempotent pending capture, and agentKey=all', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const priorDb = require.cache[dbPath];
  const repoPath = require.resolve('../src/data/repositories/agentLearningRepository');
  const priorRepo = require.cache[repoPath];

  const rowsStore = [];
  let seq = 1;

  require.cache[dbPath] = {
    exports: {
      query: async (sql, params) => {
        if (sql.includes('SELECT *') && sql.includes('LOWER(TRIM(customer_question))')) {
          const [companyId, agentKey, q] = params;
          const match = rowsStore.find(
            (r) => r.company_id === companyId && r.agent_key === agentKey && r.status === 'pending' && r.customer_question.trim().toLowerCase() === q.trim().toLowerCase()
          );
          return { rows: match ? [match] : [] };
        }
        if (sql.includes('INSERT INTO agent_learning_events')) {
          const [agentKey, companyId, eventType, customerQuestion, aiResponse, contactPhone, contactName, conversationId] = params;
          const row = {
            id: seq++,
            agent_key: agentKey,
            company_id: companyId,
            event_type: eventType,
            customer_question: customerQuestion,
            ai_response: aiResponse,
            contact_phone: contactPhone,
            contact_name: contactName,
            conversation_id: conversationId,
            status: 'pending',
          };
          rowsStore.push(row);
          return { rows: [row] };
        }
        if (sql.includes('FROM agent_learning_events') && sql.includes("status = 'pending'")) {
          if (params.length === 2) {
            const [companyId, limit] = params;
            return { rows: rowsStore.filter((r) => r.company_id === companyId && r.status === 'pending').slice(0, limit) };
          }
          const [agentKey, companyId, limit] = params;
          return { rows: rowsStore.filter((r) => r.agent_key === agentKey && r.company_id === companyId && r.status === 'pending').slice(0, limit) };
        }
        if (sql.includes('UPDATE agent_learning_events') && sql.includes("status = 'answered'")) {
          const [id, answer, companyId] = params;
          assert.ok(sql.includes('company_id = $3'));
          const row = rowsStore.find((r) => r.id === id && r.company_id === companyId);
          if (!row) return { rows: [] };
          row.human_answer = answer;
          row.status = 'answered';
          return { rows: [row] };
        }
        if (sql.includes('UPDATE agent_learning_events') && sql.includes("status = 'ignored'")) {
          const [id, companyId] = params;
          assert.ok(sql.includes('company_id = $2'));
          const row = rowsStore.find((r) => r.id === id && r.company_id === companyId);
          if (!row) return { rows: [] };
          row.status = 'ignored';
          return { rows: [row] };
        }
        return { rows: [] };
      },
    },
  };
  delete require.cache[repoPath];
  const repo = require(repoPath);

  try {
    const first = await repo.createLearningEventIdempotent({
      agentKey: 'vendedor_a',
      customerQuestion: 'Quanto custa uma betoneira?',
      conversationId: 101,
      companyId: 'tenant-a',
    });
    assert.equal(first.created, true);

    const dup = await repo.createLearningEventIdempotent({
      agentKey: 'vendedor_a',
      customerQuestion: '  quanto custa uma betoneira? ',
      conversationId: 101,
      companyId: 'tenant-a',
    });
    assert.equal(dup.created, false);
    assert.equal(dup.event.id, first.event.id);

    await repo.createLearningEventIdempotent({
      agentKey: 'vendedor_b',
      customerQuestion: 'Vocês têm andaime?',
      conversationId: 102,
      companyId: 'tenant-a',
    });
    await repo.createLearningEventIdempotent({
      agentKey: 'vendedor_x',
      customerQuestion: 'Pergunta da empresa B',
      conversationId: 201,
      companyId: 'tenant-b',
    });

    const allTenantA = await repo.getPendingEvents('all', 'tenant-a', 50);
    assert.equal(allTenantA.length, 2);
    assert.ok(allTenantA.every((r) => r.company_id === 'tenant-a'));

    // Cross-tenant IDOR attempt must return null
    const crossAnswer = await repo.answerEvent(first.event.id, 'Resposta maliciosa', 'tenant-b');
    assert.equal(crossAnswer, null);
    const crossIgnore = await repo.ignoreEvent(first.event.id, 'tenant-b');
    assert.equal(crossIgnore, null);

    const ownAnswer = await repo.answerEvent(first.event.id, 'Não trabalhamos com betoneiras.', 'tenant-a');
    assert.equal(ownAnswer.status, 'answered');
  } finally {
    if (priorDb) require.cache[dbPath] = priorDb; else delete require.cache[dbPath];
    if (priorRepo) require.cache[repoPath] = priorRepo; else delete require.cache[repoPath];
  }
});

test('AI Learning Routes RBAC & IDOR: user can access own tenant learning queue, cannot spoof x-company-id, and cannot access admin-only evolution routes', async () => {
  const repoPath = require.resolve('../src/data/repositories/agentLearningRepository');
  const priorRepo = require.cache[repoPath];
  const evoPath = require.resolve('../services/agentEvolutionService');
  const priorEvo = require.cache[evoPath];
  const routerPath = require.resolve('../src/api/routes/ai');
  const priorRouter = require.cache[routerPath];
  const ctrlPath = require.resolve('../src/api/controllers/aiController');
  const priorCtrl = require.cache[ctrlPath];

  const seenCalls = [];
  require.cache[repoPath] = {
    exports: {
      getPendingEvents: async (key, companyId) => {
        seenCalls.push(['pending', key, companyId]);
        return [{ id: 1, agent_key: 'a1', company_id: companyId, customer_question: 'Tem betoneira?' }];
      },
      getEventStats: async (key, companyId) => {
        seenCalls.push(['stats', key, companyId]);
        return { pending: 1, answered: 0, applied: 0, ignored: 0 };
      },
      answerEvent: async (id, answer, companyId) => {
        seenCalls.push(['answer', id, answer, companyId]);
        return companyId === 'tenant-a' && id === '1' ? { id: 1, company_id: 'tenant-a', human_answer: answer } : null;
      },
      ignoreEvent: async (id, companyId) => {
        seenCalls.push(['ignore', id, companyId]);
        return companyId === 'tenant-a' && id === '1' ? { id: 1, status: 'ignored' } : null;
      },
    },
  };
  require.cache[evoPath] = {
    exports: {
      learnFromAnswer: async (id, answer, _store, companyId) => {
        seenCalls.push(['apply', id, answer, companyId]);
        if (companyId !== 'tenant-a' || id !== '1') {
          throw Object.assign(new Error('Evento não encontrado'), { status: 404 });
        }
        return { targetField: 'faq', formattedContent: 'P: Tem betoneira?\nR: Não.' };
      },
      refineWholeAgent: async () => ({}),
      applyAgentChanges: async () => ({}),
      detectUnansweredQuestions: async () => 0,
    },
  };
  delete require.cache[ctrlPath];
  delete require.cache[routerPath];

  let activeAuth = { role: 'user', tenantId: 'tenant-a' };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = { role: activeAuth.role };
    req.authTenantId = activeAuth.tenantId;
    next();
  });
  app.use('/api', require(routerPath));

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;

    // Normal user can read queue for own tenant even if trying to spoof x-company-id: tenant-b
    const resList = await fetch(`${base}/ai/agent-learning/all`, {
      headers: { 'x-company-id': 'tenant-b', 'x-tenant-id': 'tenant-b' },
    });
    assert.equal(resList.status, 200);
    assert.deepEqual(seenCalls[0], ['pending', 'all', 'tenant-a']);

    // Normal user can answer own event
    const resAnswer = await fetch(`${base}/ai/agent-learning/1/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-company-id': 'tenant-b' },
      body: JSON.stringify({ answer: 'Não vendemos betoneira.' }),
    });
    assert.equal(resAnswer.status, 200);
    assert.deepEqual(seenCalls[2], ['answer', '1', 'Não vendemos betoneira.', 'tenant-a']);

    // Cross-tenant user gets 404 trying to answer/ignore/apply tenant-a's event 1
    activeAuth = { role: 'user', tenantId: 'tenant-b' };
    const crossAns = await fetch(`${base}/ai/agent-learning/1/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-company-id': 'tenant-a' },
      body: JSON.stringify({ answer: 'hack' }),
    });
    assert.equal(crossAns.status, 404);

    const crossApply = await fetch(`${base}/ai/agent-learning/1/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-company-id': 'tenant-a' },
      body: JSON.stringify({ answer: 'hack' }),
    });
    assert.equal(crossApply.status, 404);

    // Normal user is blocked (403) from admin-only agent-evolve & detect-gaps
    const evolveForbidden = await fetch(`${base}/ai/agent-evolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentKey: 'a1', instruction: 'mudar tudo' }),
    });
    assert.equal(evolveForbidden.status, 403);

    const gapsForbidden = await fetch(`${base}/ai/agent-detect-gaps/a1`, { method: 'POST' });
    assert.equal(gapsForbidden.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (priorRepo) require.cache[repoPath] = priorRepo; else delete require.cache[repoPath];
    if (priorEvo) require.cache[evoPath] = priorEvo; else delete require.cache[evoPath];
    if (priorCtrl) require.cache[ctrlPath] = priorCtrl; else delete require.cache[ctrlPath];
    if (priorRouter) require.cache[routerPath] = priorRouter; else delete require.cache[routerPath];
  }
});

test('automationEngine circuit breaker pauses AI, sets pending_human/tarja tags, and records unanswered question in agent_learning_events', async () => {
  const modules = {
    aiService: require.resolve('../services/ai.service'),
    aiToggle: require.resolve('../src/infrastructure/config/aiToggle'),
    sessionMgr: require.resolve('../services/sessionManager'),
    convRepo: require.resolve('../src/data/repositories/conversationRepository'),
    outboundQ: require.resolve('../services/outboundQueueService'),
    crmIntel: require.resolve('../services/crm-intelligence'),
    aiAgentSvc: require.resolve('../src/ai/agents/services/aiAgentService'),
    learnRepo: require.resolve('../src/data/repositories/agentLearningRepository'),
    businessHours: require.resolve('../src/infrastructure/config/businessHours'),
    autoEngine: require.resolve('../services/automationEngine'),
  };
  const saved = {};
  for (const [k, p] of Object.entries(modules)) {
    saved[k] = require.cache[p];
  }

  const recordedEvents = [];
  const convUpdates = [];
  const emittedSocketEvents = [];
  const enqueuedMessages = [];

  require.cache[modules.aiService] = {
    exports: {
      getAIIntegrationStatus: async () => ({ aiOn: true, provider: 'zai', model: 'qwen2.5:3b' }),
      processAI: async () => ({
        reply: aiAntiRepetitionService.GRACEFUL_HANDOFF_MESSAGE,
        response: aiAntiRepetitionService.GRACEFUL_HANDOFF_MESSAGE,
        circuitBreakerTriggered: true,
        circuitBreakerReason: 'unknown_catalog_item',
        needsHuman: true,
        tagsToAdd: ['intervencao_humana', 'precisa_humano', 'delirio_evitado'],
        provider: 'zai',
        model: 'qwen2.5:3b',
      }),
    },
  };
  require.cache[modules.aiToggle] = {
    exports: { getAutomationPermission: async () => ({ allowed: true }) },
  };
  require.cache[modules.sessionMgr] = {
    exports: { getSession: () => ({ companyId: 'tenant-1', systemConnected: true, automationPaused: false }) },
  };
  require.cache[modules.convRepo] = {
    exports: {
      getConversationByPhone: async () => ({ id: 55, company_id: 'tenant-1', session_id: 'main', ai_enabled: true, tags: [] }),
      updateConversationAIEnabled: async () => ({}),
      updateConversationState: async (id, fields, companyId) => {
        convUpdates.push({ id, fields, companyId });
        return { id, ...fields };
      },
    },
  };
  require.cache[modules.outboundQ] = {
    exports: {
      enqueue: async (item) => enqueuedMessages.push(item),
      enqueueBatch: async (items) => enqueuedMessages.push(...items),
    },
  };
  require.cache[modules.crmIntel] = {
    exports: {
      processIncomingMessage: async () => ({
        leadHistory: [],
        funnelStage: 'interested',
        analysis: {},
        tags: [],
      }),
    },
  };
  require.cache[modules.aiAgentSvc] = {
    exports: {
      listAgents: async () => [{ key: 'atendente_1', name: 'Atendente 1', active: true, sessionIds: ['main'], delayProfile: { minMs: 0, maxMs: 0 }, typingDelayProfile: { minMs: 0, maxMs: 0 } }],
      getActiveAgentsSync: () => [{ key: 'atendente_1', name: 'Atendente 1', active: true, sessionIds: ['main'], delayProfile: { minMs: 0, maxMs: 0 }, typingDelayProfile: { minMs: 0, maxMs: 0 } }],
    },
  };
  require.cache[modules.learnRepo] = {
    exports: {
      createLearningEventIdempotent: async (payload) => {
        recordedEvents.push(payload);
        return { event: { id: 99, ...payload }, created: true };
      },
      createLearningEvent: async (payload) => {
        recordedEvents.push(payload);
        return { id: 99, ...payload };
      },
    },
  };
  require.cache[modules.businessHours] = {
    exports: { businessHours: { autoReplyOutsideHours: false }, isBusinessOpen: () => true },
  };
  delete require.cache[modules.autoEngine];
  const automationEngine = require(modules.autoEngine);

  try {
    const res = await automationEngine.processMessage({
      payload: { phone: '5531999990000', text: 'Vocês têm betoneira 400L?' },
      conversation: { id: 55, company_id: 'tenant-1', session_id: 'main', name: 'Carlos', aiEnabled: true },
      store: {
        io: { emit: (ev, data) => emittedSocketEvents.push({ ev, data }) },
      },
      sock: {},
      sessionId: 'main',
    });

    assert.equal(res.success, true);
    assert.equal(recordedEvents.length, 1);
    assert.equal(recordedEvents[0].customerQuestion, 'Vocês têm betoneira 400L?');
    assert.equal(recordedEvents[0].companyId, 'tenant-1');
    assert.equal(recordedEvents[0].agentKey, 'atendente_1');

    assert.equal(convUpdates.length, 1);
    assert.equal(convUpdates[0].fields.aiEnabled, false);
    assert.equal(convUpdates[0].fields.status, 'pending_human');
    assert.equal(convUpdates[0].fields.funnel_stage, 'intervencao_humana');
    assert.ok(convUpdates[0].fields.tags.includes('intervencao_humana'));
    assert.ok(convUpdates[0].fields.tags.includes('precisa_humano'));

    const updateSock = emittedSocketEvents.find((e) => e.ev === 'conversation:update');
    assert.ok(updateSock);
    assert.equal(updateSock.data.needsHuman, true);
    assert.equal(enqueuedMessages.length, 1);
    assert.equal(enqueuedMessages[0].metadata.circuitBreakerHandoff, true);
  } finally {
    for (const [k, p] of Object.entries(modules)) {
      if (saved[k]) require.cache[p] = saved[k];
      else delete require.cache[p];
    }
  }
});

test('persistOutgoingMessageRecord triggers real-time experienceEngine.registerHumanIntervention asynchronously on human reply', async () => {
  const modules = {
    convRepo: require.resolve('../src/data/repositories/conversationRepository'),
    msgRepo: require.resolve('../src/data/repositories/messageRepository'),
    expEngine: require.resolve('../src/ai/evolutionary/experienceEngine'),
    memGraph: require.resolve('../services/agentMemoryGraphService'),
    sync: require.resolve('../services/sync'),
    persistOut: require.resolve('../src/api/controllers/messages/send/persistOutgoing'),
  };
  const saved = {};
  for (const [k, p] of Object.entries(modules)) {
    saved[k] = require.cache[p];
  }

  const interventions = [];
  const graphLearns = [];

  require.cache[modules.convRepo] = {
    exports: {
      getConversationById: async () => ({
        id: 77,
        company_id: 'tenant-a',
        session_id: 'main',
        ai_enabled: false,
        status: 'pending_human',
        funnel_stage: 'intervencao_humana',
        tags: ['intervencao_humana', 'precisa_humano'],
        agent_name: 'atendente_a',
      }),
      updateConversationState: async (_id, fields) => ({ id: 77, ...fields }),
    },
  };
  require.cache[modules.msgRepo] = {
    exports: {
      create: async (data) => ({ id: 501, ...data }),
    },
  };
  require.cache[modules.expEngine] = {
    exports: {
      registerHumanIntervention: async (payload) => {
        interventions.push(payload);
        return { ok: true, eventId: 12 };
      },
      recordExperienceEvent: async () => 13,
    },
  };
  require.cache[modules.memGraph] = {
    exports: {
      learnFromInteraction: async (payload) => {
        graphLearns.push(payload);
      },
    },
  };
  require.cache[modules.sync] = {
    exports: { syncEngine: { dispatch: () => {} } },
  };

  delete require.cache[modules.persistOut];
  const { persistOutgoingMessageRecord } = require(modules.persistOut);

  try {
    const out = await persistOutgoingMessageRecord({ messages: [], conversations: [] }, {
      companyId: 'tenant-a',
      conversationId: 77,
      phone: '5531999990000',
      sessionId: 'main',
      source: 'human',
      text: 'Não trabalhamos com betoneira no momento, mas temos cimento por R$ 21,90.',
    });

    assert.ok(out.message);
    assert.equal(out.conversation.funnel_stage, 'em_atendimento');

    // Allow setImmediate callback to run
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(interventions.length, 1);
    assert.equal(interventions[0].conversationId, 77);
    assert.equal(interventions[0].companyId, 'tenant-a');
    assert.equal(interventions[0].reason, 'human_inbox_resolution');
    assert.match(interventions[0].humanText, /Não trabalhamos com betoneira/);
  } finally {
    for (const [k, p] of Object.entries(modules)) {
      if (saved[k]) require.cache[p] = saved[k];
      else delete require.cache[p];
    }
  }
});

test('testAIConnection preserves FAQ/rules/memory, injects catalog math, and logs learning gap on uncataloged product', async () => {
  const modules = {
    router: require.resolve('../services/aiModelRouter'),
    aiAgentSvc: require.resolve('../src/ai/agents/services/aiAgentService'),
    learnRepo: require.resolve('../src/data/repositories/agentLearningRepository'),
    productBrain: require.resolve('../services/productBrain'),
    quickReply: require.resolve('../services/quickReplyService'),
    quickReplyCap: require.resolve('../services/quickReplyCapability'),
    aiSvc: require.resolve('../services/ai.service'),
  };
  const saved = {};
  for (const [k, p] of Object.entries(modules)) saved[k] = require.cache[p];

  let capturedSystemPrompt = '';
  const createdGaps = [];

  require.cache[modules.router] = {
    exports: {
      normalizeRoutingMode: (m) => String(m || 'AUTO').toUpperCase(),
      getModelMeta: () => ({ maxOutputTokens: 2048, supportsTemperature: true }),
      resolveBaseUrl: () => 'http://127.0.0.1:11434/v1',
      executeChatCompletion: async ({ systemPrompt, messages }) => {
        capturedSystemPrompt = systemPrompt;
        const userText = String(messages[messages.length - 1]?.content || '');
        if (/betoneira/i.test(userText)) {
          return { ok: true, reply: 'Vou confirmar esse item.', providerId: 'zai', modelId: 'qwen2.5:3b', latencyMs: 10, promptTokens: 50, completionTokens: 10, totalTokens: 60 };
        }
        return { ok: true, reply: 'O total para 10 cimentos fica em R$ 219,00.', providerId: 'zai', modelId: 'qwen2.5:3b', latencyMs: 10, promptTokens: 50, completionTokens: 15, totalTokens: 65 };
      },
    },
  };
  require.cache[modules.aiAgentSvc] = {
    exports: {
      listAgents: async () => [],
      getAgentsSync: () => [{
        key: 'loja_a',
        name: 'Vendedor A',
        company: 'Loja Teste',
        storeId: 'store_1',
        products: '| Cimento | R$ 21,90 | saco |',
        faq: 'P: Fazem entrega? R: Sim.',
        rules: 'Nunca invente preços.',
        hours: '08h às 18h',
        memory: 'Instagram oficial: @lojateste',
        escalationActive: true,
      }],
      getStoreKnowledge: async () => '',
      sessionKnowledge: async () => '',
    },
  };
  require.cache[modules.learnRepo] = {
    exports: {
      createLearningEventIdempotent: async (payload) => {
        createdGaps.push(payload);
        return { event: { id: 88, ...payload }, created: true };
      },
    },
  };
  require.cache[modules.productBrain] = {
    exports: { getStoreCatalog: async () => [] },
  };
  require.cache[modules.quickReply] = {
    exports: { listQuickReplies: async () => [] },
  };
  require.cache[modules.quickReplyCap] = {
    exports: { findBestMatchForContext: async () => null },
  };

  delete require.cache[modules.aiSvc];
  const { testAIConnection } = require(modules.aiSvc);

  try {
    const okRes = await testAIConnection({
      companyId: 'tenant-z',
      agentKey: 'loja_a',
      message: 'Quero 10 cimentos',
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.circuitBreakerTriggered, false);
    assert.ok(capturedSystemPrompt.includes('Fazem entrega?'), 'FAQ must not be stripped in live sandbox');
    assert.ok(capturedSystemPrompt.includes('Nunca invente preços.'), 'Rules must not be stripped in live sandbox');
    assert.ok(capturedSystemPrompt.includes('@lojateste'), 'Memory must not be stripped in live sandbox');
    assert.ok(capturedSystemPrompt.includes('R$ 219,00'), 'Catalog pricing calculation must be injected into prompt');

    const gapRes = await testAIConnection({
      companyId: 'tenant-z',
      agentKey: 'loja_a',
      message: 'Quanto custa uma betoneira?',
    });
    assert.equal(gapRes.ok, true);
    assert.equal(gapRes.circuitBreakerTriggered, true);
    assert.equal(gapRes.needsHuman, true);
    assert.equal(gapRes.missingCatalogItem, 'betoneira');
    assert.equal(gapRes.learningEventCreated, true);
    assert.equal(gapRes.learningEventId, 88);
    assert.equal(createdGaps.length, 1);
    assert.equal(createdGaps[0].companyId, 'tenant-z');
  } finally {
    for (const [k, p] of Object.entries(modules)) {
      if (saved[k]) require.cache[p] = saved[k];
      else delete require.cache[p];
    }
  }
});

test('testAIConnection still trips circuit breaker and records learning gap when router fails and local brain fallback runs', async () => {
  const modules = {
    router: require.resolve('../services/aiModelRouter'),
    localBrain: require.resolve('../services/aiLocalBrainService'),
    aiAgentSvc: require.resolve('../src/ai/agents/services/aiAgentService'),
    learnRepo: require.resolve('../src/data/repositories/agentLearningRepository'),
    productBrain: require.resolve('../services/productBrain'),
    quickReply: require.resolve('../services/quickReplyService'),
    quickReplyCap: require.resolve('../services/quickReplyCapability'),
    aiSvc: require.resolve('../services/ai.service'),
  };
  const saved = {};
  for (const [k, p] of Object.entries(modules)) saved[k] = require.cache[p];

  const createdGaps = [];
  require.cache[modules.router] = {
    exports: {
      normalizeRoutingMode: (m) => String(m || 'AUTO').toUpperCase(),
      getModelMeta: () => ({ maxOutputTokens: 2048, supportsTemperature: true }),
      resolveBaseUrl: () => 'http://127.0.0.1:11434/v1',
      executeChatCompletion: async () => ({ ok: false, error: 'ZAI gateway offline' }),
    },
  };
  require.cache[modules.localBrain] = {
    exports: {
      synthesizeIntelligentPersonaResponse: async () => 'Vou confirmar com a equipe.',
    },
  };
  require.cache[modules.aiAgentSvc] = {
    exports: {
      listAgents: async () => [],
      getAgentsSync: () => [{ key: 'loja_a', name: 'Vendedor A', products: '| Cimento | R$ 21,90 | saco |' }],
      getStoreKnowledge: async () => '',
      sessionKnowledge: async () => '',
    },
  };
  require.cache[modules.learnRepo] = {
    exports: {
      createLearningEventIdempotent: async (payload) => {
        createdGaps.push(payload);
        return { event: { id: 105, ...payload }, created: true };
      },
    },
  };
  require.cache[modules.productBrain] = { exports: { getStoreCatalog: async () => [] } };
  require.cache[modules.quickReply] = { exports: { listQuickReplies: async () => [] } };
  require.cache[modules.quickReplyCap] = { exports: { findBestMatchForContext: async () => null } };

  delete require.cache[modules.aiSvc];
  const { testAIConnection } = require(modules.aiSvc);

  try {
    const res = await testAIConnection({
      companyId: 'tenant-fb',
      agentKey: 'loja_a',
      message: 'Quanto custa uma betoneira?',
    });
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'vps_hybrid_brain');
    assert.equal(res.circuitBreakerTriggered, true);
    assert.equal(res.needsHuman, true);
    assert.equal(res.missingCatalogItem, 'betoneira');
    assert.equal(res.learningEventCreated, true);
    assert.equal(res.learningEventId, 105);
    assert.equal(createdGaps.length, 1);
    assert.equal(createdGaps[0].companyId, 'tenant-fb');
  } finally {
    for (const [k, p] of Object.entries(modules)) {
      if (saved[k]) require.cache[p] = saved[k];
      else delete require.cache[p];
    }
  }
});

test('GET /api/ai/evolution/overview blocks normal user with 403 and allows admin', async () => {
  const aiConfigCtrlPath = require.resolve('../src/api/controllers/aiConfigController');
  const priorCtrl = require.cache[aiConfigCtrlPath];
  const aiConfigRoutePath = require.resolve('../src/api/routes/aiConfig');
  const priorRoute = require.cache[aiConfigRoutePath];

  require.cache[aiConfigCtrlPath] = {
    exports: new Proxy({}, {
      get: (_target, prop) => (prop === 'getAIEvolution'
        ? (_req, res) => res.json({ success: true })
        : (_req, res) => res.json({ success: true })),
    }),
  };
  delete require.cache[aiConfigRoutePath];

  let role = 'user';
  const app = express();
  app.use((req, _res, next) => {
    req.auth = { role };
    req.authTenantId = 'tenant-a';
    next();
  });
  app.use('/api', require(aiConfigRoutePath));

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const userRes = await fetch(`${base}/ai/evolution/overview`);
    assert.equal(userRes.status, 403);

    role = 'admin';
    const adminRes = await fetch(`${base}/ai/evolution/overview`);
    assert.equal(adminRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (priorCtrl) require.cache[aiConfigCtrlPath] = priorCtrl; else delete require.cache[aiConfigCtrlPath];
    if (priorRoute) require.cache[aiConfigRoutePath] = priorRoute; else delete require.cache[aiConfigRoutePath];
  }
});
