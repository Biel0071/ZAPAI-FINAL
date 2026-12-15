'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const inboundBurstCoordinator = require('../services/inboundBurstCoordinator');
const outboundQueueService = require('../services/outboundQueueService');
const storePersonalityEngine = require('../services/storePersonalityEngine');

test('inboundBurstCoordinator coalesces fragmented "oi / bom dia / tem 50 cimentos?" burst into 1 automation run', async () => {
  inboundBurstCoordinator.clearAllBursts();
  const runs = [];

  const mockExec = async ({ payload }) => {
    runs.push({
      text: payload.text,
      burstTexts: payload.burstTexts,
      burstMessagesCount: payload.burstMessagesCount,
    });
    return { success: true, queueCount: 1 };
  };

  const p1 = inboundBurstCoordinator.scheduleInboundMessage({
    payload: { phone: '5531999991111', text: 'oi', companyId: 'tenant-burst-1' },
    conversation: { id: 'conv-b1', company_id: 'tenant-burst-1', phone: '5531999991111' },
    sessionId: 'sess-b1',
    debounceMs: 80,
    executeAutomation: mockExec,
  });

  await new Promise((r) => setTimeout(r, 20));
  const p2 = inboundBurstCoordinator.scheduleInboundMessage({
    payload: { phone: '5531999991111', text: 'bom dia', companyId: 'tenant-burst-1' },
    conversation: { id: 'conv-b1', company_id: 'tenant-burst-1', phone: '5531999991111' },
    sessionId: 'sess-b1',
    debounceMs: 80,
    executeAutomation: mockExec,
  });

  await new Promise((r) => setTimeout(r, 20));
  const p3 = inboundBurstCoordinator.scheduleInboundMessage({
    payload: { phone: '5531999991111', text: 'tem 50 cimentos?', companyId: 'tenant-burst-1' },
    conversation: { id: 'conv-b1', company_id: 'tenant-burst-1', phone: '5531999991111' },
    sessionId: 'sess-b1',
    debounceMs: 80,
    executeAutomation: mockExec,
  });

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(runs.length, 1, '3 rapid fragments must trigger exactly 1 AI generation');
  assert.equal(runs[0].text, 'oi\nbom dia\ntem 50 cimentos?');
  assert.equal(runs[0].burstMessagesCount, 3);
  assert.equal(r1.combinedText, runs[0].text);
  assert.equal(r2.combinedText, runs[0].text);
  assert.equal(r3.combinedText, runs[0].text);
  inboundBurstCoordinator.clearAllBursts();
});

test('outboundQueueService + inboundBurstCoordinator: new fragment during response delay cancels queued AI reply immediately and recompiles together', async () => {
  inboundBurstCoordinator.clearAllBursts();

  const sessionId = 'sess-delay-1';
  const companyId = 'tenant-delay-1';
  const conversationId = 'conv-delay-1';
  const phone = '5531988887777';

  // Seed pending AI item simulating an already-generated reply waiting in responseDelayMs=6000
  const queuedItem = await outboundQueueService.enqueue({
    companyId,
    phone,
    sessionId,
    text: 'Anotei 50 cimentos.',
    metadata: {
      ai_response: true,
      conversationId,
      responseDelayMs: 6000,
    },
  });

  assert.equal(outboundQueueService.listPending(20, companyId).some((i) => i.id === queuedItem.id), true);

  // Also test waitInterruptible wake speed directly via cancelPendingAiItems on a 2nd in-flight scenario:
  // First verify scheduleInboundMessage cancels queuedItem AND keeps "quero 50 cimentos" context if scheduled via burst!
  await outboundQueueService.cancelPendingAiItems({ companyId, sessionId, phone, conversationId });
  assert.equal(outboundQueueService.listPending(20, companyId).some((i) => i.id === queuedItem.id), false);

  // Full end-to-end burst + pre-dispatch cancel flow:
  const runs = [];
  await inboundBurstCoordinator.scheduleInboundMessage({
    payload: { phone, text: 'quero 50 cimentos', companyId },
    conversation: { id: conversationId, company_id: companyId, phone },
    sessionId,
    debounceMs: 40,
    executeAutomation: async ({ payload }) => {
      runs.push(payload.text);
      await outboundQueueService.enqueue({
        companyId,
        phone,
        sessionId,
        text: 'Resposta 1 parcial',
        metadata: {
          ai_response: true,
          conversationId,
          burstKey: payload.burstKey,
          burstEpoch: payload.burstEpoch,
          responseDelayMs: 5000,
        },
      });
      return { success: true };
    },
  });

  assert.equal(runs.length, 1);
  assert.equal(runs[0], 'quero 50 cimentos');
  assert.equal(outboundQueueService.listPending(20, companyId).length, 1);

  // Customer sends second fragment BEFORE the 5000ms delay finishes!
  await inboundBurstCoordinator.scheduleInboundMessage({
    payload: { phone, text: 'e 100 tijolos 12 furos', companyId },
    conversation: { id: conversationId, company_id: companyId, phone },
    sessionId,
    debounceMs: 40,
    executeAutomation: async ({ payload }) => {
      runs.push(payload.text);
      return { success: true };
    },
  });

  // Old queued reply must have been cancelled automatically, and second run received BOTH fragments!
  assert.equal(outboundQueueService.listPending(20, companyId).length, 0);
  assert.equal(runs.length, 2);
  assert.equal(runs[1], 'quero 50 cimentos\ne 100 tijolos 12 furos');

  // Cleanup test queue items from state
  await outboundQueueService.cancelPendingAiItems({ companyId, sessionId, phone, conversationId });
  inboundBurstCoordinator.clearAllBursts();
});

test('storePersonalityEngine rotates openings naturally, forbids duplicate greetings on turn 2+, tracks stages & customer style', () => {
  storePersonalityEngine.resetLocalPersonalityCaches();

  // First turn greeting rotation across 2 new clients in the same store
  const g1 = storePersonalityEngine.selectGreetingVariation({
    message: 'oi\nbom dia\ntem cimento?',
    alreadyGreeted: false,
    scopeKey: 'tenant-p:store-1',
  });
  const g2 = storePersonalityEngine.selectGreetingVariation({
    message: 'bom dia',
    alreadyGreeted: false,
    scopeKey: 'tenant-p:store-1',
  });
  assert.equal(g1.shouldGreet, true);
  assert.equal(g2.shouldGreet, true);
  assert.notEqual(g1.suggestedOpening, g2.suggestedOpening, 'Greeting opening must vary across starts');
  assert.match(g1.directive, /responda imediatamente/i);

  // Follow-up turn must forbid repeating greeting
  const gTurn2 = storePersonalityEngine.selectGreetingVariation({
    message: 'e quanto fica 100?',
    alreadyGreeted: true,
    scopeKey: 'tenant-p:store-1',
  });
  assert.equal(gTurn2.shouldGreet, false);
  assert.match(gTurn2.directive, /NÃO repita saudação/i);

  // Continuity stage progression + pending question + settled facts
  const contQuote = storePersonalityEngine.analyzeConversationContinuity({
    message: 'quero 10 camisetas\ne 2 bonés',
    history: [
      { role: 'user', content: 'oi' },
      { role: 'assistant', content: 'Olá! Em que posso ajudar hoje? Qual produto procura?' },
    ],
    catalogPricing: { matchedItems: [{ name: 'CAMISETA', quantity: 10 }] },
  });
  assert.equal(contQuote.stageId, 'cotacao');
  assert.equal(contQuote.alreadyGreeted, true);
  assert.equal(contQuote.burstLinesCount, 2);
  assert.equal(contQuote.lastAssistantQuestion, 'Qual produto procura?');

  const contClose = storePersonalityEngine.analyzeConversationContinuity({
    message: 'pode fechar e mandar o pix pra entregar no Centro',
    history: [
      { role: 'user', content: 'quero 10 camisetas' },
      { role: 'assistant', content: 'Fica R$ 499,00. Entrega ou retirada?' },
    ],
    catalogPricing: {
      carryOverItems: [{ name: 'CAMISETA', quantity: 10 }],
    },
  });
  assert.equal(contClose.stageId, 'fechamento');
  assert.ok(contClose.settledFacts.some((f) => f.includes('Pix')));
  assert.ok(contClose.settledFacts.some((f) => f.includes('entrega')));

  // Customer communication profile adaptation
  const pDirect = storePersonalityEngine.analyzeCustomerProfile({
    message: '50 cimentos\nquanto?',
    history: [],
  });
  const pConsultive = storePersonalityEngine.analyzeCustomerProfile({
    message: 'Boa tarde, gostaria de entender por gentileza qual a diferença de rendimento entre o bloco estrutural e o tijolo cerâmico para parede externa?',
    history: [],
  });
  assert.equal(pDirect.styleId, 'direto_objetivo');
  assert.equal(pConsultive.styleId, 'consultivo_detalhado');

  // Compactness check for prompt budget
  const block = storePersonalityEngine.buildStorePersonalityPromptBlock({
    continuity: contQuote,
    customerProfile: pDirect,
    greetingVariation: gTurn2,
    storeDna: { summaryLine: 'DNA evolutivo (12 atendimentos): perfil comum direto/objetivo; dúvidas frequentes: Preço.' },
    isGreetingOnly: false,
  });
  assert.ok(block.length <= 480, `Store personality prompt block must remain compact (got ${block.length})`);
  assert.match(block, /2 mensagens seguidas/);
});

test('storePersonalityEngine isolates Store Personality DNA across companies/stores during offline or DB-backed runs', async () => {
  storePersonalityEngine.resetLocalPersonalityCaches();

  const beforeAlpha = await storePersonalityEngine.recallStorePersonalityDNA({
    companyId: 'tenant-alpha',
    storeId: 'store-alpha',
    agentKey: 'ana',
  });
  const beforeBeta = await storePersonalityEngine.recallStorePersonalityDNA({
    companyId: 'tenant-beta',
    storeId: 'store-beta',
    agentKey: 'ana',
  });

  await storePersonalityEngine.evolveStorePersonalityFromTurn({
    companyId: 'tenant-alpha',
    storeId: 'store-alpha',
    agentKey: 'ana',
    message: 'urgente quero 10 sacos hoje no pix',
    customerProfile: { styleId: 'urgente_decidido' },
    continuity: { stageId: 'fechamento', burstLinesCount: 2 },
    greetingIdx: 2,
  });

  storePersonalityEngine.resetLocalPersonalityCaches();
  const dnaAlpha = await storePersonalityEngine.recallStorePersonalityDNA({
    companyId: 'tenant-alpha',
    storeId: 'store-alpha',
    agentKey: 'ana',
  });
  const dnaBeta = await storePersonalityEngine.recallStorePersonalityDNA({
    companyId: 'tenant-beta',
    storeId: 'store-beta',
    agentKey: 'ana',
  });

  assert.equal(dnaAlpha.interactionsCount, beforeAlpha.interactionsCount + 1);
  assert.equal(dnaAlpha.burstInteractionsCount, beforeAlpha.burstInteractionsCount + 1);
  assert.match(dnaAlpha.summaryLine, /ágil\/decidido/i);
  assert.equal(dnaBeta.interactionsCount, beforeBeta.interactionsCount);
});
