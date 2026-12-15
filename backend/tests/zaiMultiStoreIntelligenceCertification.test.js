'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { query } = require('../src/infrastructure/config/database');
const catalogPricingEngine = require('../services/catalogPricingEngine');
const conversationMemoryEngine = require('../services/conversationMemoryEngine');

function withMockedModules(mocks, fn) {
  const saved = new Map();
  for (const [modPath, modExports] of Object.entries(mocks)) {
    const resolved = require.resolve(modPath);
    saved.set(resolved, require.cache[resolved]);
    if (modExports === null) {
      delete require.cache[resolved];
    } else {
      require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: modExports };
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [resolved, prev] of saved.entries()) {
        if (prev) require.cache[resolved] = prev;
        else delete require.cache[resolved];
      }
    });
}

test('ZAI Certification: integer-cents math, bare/word quantities, incremental cart ops, missing-price guard & delivery questions', () => {
  const dbProducts = [
    { id: 'p_cim', name: 'CIMENTO CP II 50KG', price: 21.9, unit: 'saco' },
    { id: 'p_t12', name: 'TIJOLO 12 FUROS', price: 900.0, unit: 'milheiro' },
    { id: 'p_t9', name: 'TIJOLO 9 FUROS', price: 850.0, unit: 'milheiro' },
    { id: 'p_t8', name: 'TIJOLO 8 FUROS', price: 780.0, unit: 'milheiro' },
    { id: 'p_sem_preco', name: 'PORTA DE MADEIRA MACICA', price: 0, unit: 'unidade' },
  ];

  // Turn 1: "Quero 100 cimentos e 10 tijolos"
  const turn1 = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 100 cimentos e 10 tijolos',
    history: [],
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn1.matchedItems.length, 1);
  assert.equal(turn1.matchedItems[0].name, 'CIMENTO CP II 50KG');
  assert.equal(turn1.matchedItems[0].quantity, 100);
  assert.equal(turn1.matchedItems[0].lineTotalCents, 219000);
  assert.equal(turn1.ambiguousMatches.length, 1);
  assert.equal(turn1.ambiguousMatches[0].requestedQuantity, 10);
  assert.equal(turn1.isUnknownCatalogRequest, false);

  // Turn 2: "Pode ser do 12, quero 1000 mais os cimentos"
  const state1 = {
    cartItems: turn1.activeCartItems,
    pendingQuestions: turn1.pendingQuestions,
    lastTargetItemName: 'CIMENTO CP II 50KG',
  };
  const turn2 = catalogPricingEngine.analyzeMessagePricing({
    message: 'Pode ser do 12, quero 1000 mais os cimentos',
    history: [
      { role: 'user', content: 'Quero 100 cimentos e 10 tijolos' },
      { role: 'assistant', content: 'Temos 100x Cimento (R$ 2.190,00). Qual tijolo prefere (12, 9 ou 8 furos)?' },
    ],
    priorState: state1,
    dbProducts,
    strictStoreIsolation: true,
  });
  const cim2 = turn2.activeCartItems.find((i) => /CIMENTO/i.test(i.name));
  const tij2 = turn2.activeCartItems.find((i) => /12 FUROS/i.test(i.name));
  assert.ok(cim2, 'Cimento preserved');
  assert.ok(tij2, 'Tijolo 12 furos resolved');
  assert.equal(cim2.quantity, 100);
  assert.equal(cim2.lineTotalCents, 219000);
  assert.equal(tij2.quantity, 1000);
  assert.equal(tij2.lineTotalCents, 90000);
  assert.equal(turn2.productsSubtotalCents, 309000);

  // Turn 3: "Quero mil tijolos" (must preserve 100 cimentos!)
  const state2 = { cartItems: turn2.activeCartItems, pendingQuestions: [], lastTargetItemName: tij2.name };
  const turn3 = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero mil tijolos',
    history: [
      { role: 'user', content: 'Pode ser do 12, quero 1000 mais os cimentos' },
      { role: 'assistant', content: 'Anotado: 100x Cimento + 1000x Tijolo 12 Furos.' },
    ],
    priorState: state2,
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn3.activeCartItems.find((i) => /CIMENTO/i.test(i.name))?.quantity, 100);
  assert.equal(turn3.activeCartItems.find((i) => /12 FUROS/i.test(i.name))?.quantity, 1000);
  assert.equal(turn3.activeCartSubtotalCents, 309000);

  // Turn 4: Bare number "1000" targeting pending tijolo without dropping cimento or resetting cart
  const turn4 = catalogPricingEngine.analyzeMessagePricing({
    message: '1000',
    history: [
      { role: 'user', content: 'Quero 100 cimentos e 10 tijolos' },
      { role: 'assistant', content: 'Qual tijolo prefere (12, 9 ou 8 furos)?' },
    ],
    priorState: state1,
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn4.isUnknownCatalogRequest, false);
  assert.equal(turn4.activeCartItems.find((i) => /CIMENTO/i.test(i.name))?.quantity, 100);
  assert.ok(turn4.ambiguousMatches.length >= 1 || turn4.matchedItems.some((m) => /TIJOLO/i.test(m.name)));

  // Turn 5: Delivery informational question must never trigger unknown item
  const turn5 = catalogPricingEngine.analyzeMessagePricing({
    message: 'entrega, como funciona',
    history: [{ role: 'assistant', content: 'Anotado: 100x Cimento + 1000x Tijolo 12 Furos.' }],
    priorState: state2,
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn5.isInformationalQuery, true);
  assert.equal(turn5.isUnknownCatalogRequest, false);
  assert.equal(turn5.activeCartItems.length, 2);

  // Turn 6: Removal ("tira o tijolo") keeps cimento
  const turn6 = catalogPricingEngine.analyzeMessagePricing({
    message: 'tira o tijolo',
    history: [],
    priorState: state2,
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn6.operation, 'removal');
  assert.equal(turn6.activeCartItems.length, 1);
  assert.equal(turn6.activeCartItems[0].name, 'CIMENTO CP II 50KG');
  assert.equal(turn6.activeCartSubtotalCents, 219000);

  // Turn 7: Missing price item requires validation & quoteDefinitive=false
  const turn7 = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero 2 porta de madeira macica',
    history: [],
    dbProducts,
    strictStoreIsolation: true,
  });
  assert.equal(turn7.requiresPriceValidation, true);
  assert.equal(turn7.quoteDefinitive, false);
});

test('ZAI Certification: Real PostgreSQL multi-store isolation, persistence across cache clear, escalation policy & concurrency', async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const companyId = `cert_co_${suffix}`;
  const storeAId = `store_a_${suffix}`;
  const storeBId = `store_b_${suffix}`;
  const prodA1 = `prod_a1_${suffix}`;
  const prodA2 = `prod_a2_${suffix}`;
  const prodB1 = `prod_b1_${suffix}`;

  await query(
    `INSERT INTO ai_stores (company_id, id, name, segment, knowledge) VALUES
     ($1, $2, 'Loja Alfa Materiais', 'Materiais', 'Frete fixo de R$ 50,00 para entregas locais. Retirada gratuita.'),
     ($1, $3, 'Loja Beta Construtora', 'Materiais', 'Entrega em até 24h úteis.')`,
    [companyId, storeAId, storeBId]
  );

  await query(
    `INSERT INTO products (id, company_id, store_id, name, description, price, category, stock) VALUES
     ($1, $4, $5, 'CIMENTO ALFA 50KG', 'Saco de cimento 50kg', 21.90, 'Cimento', 200),
     ($2, $4, $5, 'TIJOLO 12 FUROS ALFA', 'Milheiro de tijolo cerâmico 12 furos', 900.00, 'Alvenaria', 50),
     ($3, $4, $6, 'CIMENTO BETA 50KG', 'Saco de cimento 50kg', 34.50, 'Cimento', 150)`,
    [prodA1, prodA2, prodB1, companyId, storeAId, storeBId]
  );

  try {
    await withMockedModules(
      {
        [require.resolve('../services/aiCredentialVault')]: {
          normalizeProviderId: () => 'zai',
          resolveEffectiveCredential: async () => ({
            apiKey: 'ap_cert_test_key',
            scope: 'company',
            defaultModel: 'qwen2.5:3b',
          }),
        },
        [require.resolve('../services/aiModelRouter')]: {
          normalizeRoutingMode: (m) => m || 'AUTO',
          getModelMeta: (id) => ({ id: id || 'qwen2.5:3b', family: 'qwen2.5' }),
          executeChatCompletion: async ({ systemPrompt, messages }) => {
            const lastUser = String(messages?.[messages.length - 1]?.content || '').toLowerCase();
            if (lastUser.includes('piscina') || lastUser.includes('foguete')) {
              return {
                ok: true,
                reply: 'Não encontrei piscina no catálogo da loja.',
                modelId: 'qwen2.5:3b',
                routingMode: 'AUTO',
                credentialScope: 'company',
                promptTokens: 120,
                completionTokens: 20,
                totalTokens: 140,
                latencyMs: 18,
              };
            }
            if (lastUser.includes('entrega')) {
              return {
                ok: true,
                reply: 'Entregamos na região com frete calculado pelo CEP ou retirada gratuita na loja. Prefere informar seu CEP?',
                modelId: 'qwen2.5:3b',
                routingMode: 'AUTO',
                credentialScope: 'company',
                promptTokens: 130,
                completionTokens: 25,
                totalTokens: 155,
                latencyMs: 20,
              };
            }
            if (lastUser === '1000' || lastUser === 'sim' || lastUser === 'pode ser' || lastUser === 'quero esse' || lastUser === 'quanto fica?' || lastUser === 'g') {
              return {
                ok: true,
                reply: 'Perfeito, anotei sua confirmação aqui! Seu pedido segue com os itens selecionados. Prefere entrega ou retirada?',
                modelId: 'qwen2.5:3b',
                routingMode: 'AUTO',
                credentialScope: 'company',
                promptTokens: 110,
                completionTokens: 22,
                totalTokens: 132,
                latencyMs: 15,
              };
            }
            if (systemPrompt.includes('CIMENTO BETA') || lastUser.includes('beta')) {
              return {
                ok: true,
                reply: 'Anotei 100x CIMENTO BETA 50KG = R$ 3.450,00.',
                modelId: 'qwen2.5:3b',
                routingMode: 'AUTO',
                credentialScope: 'company',
                promptTokens: 140,
                completionTokens: 20,
                totalTokens: 160,
                latencyMs: 21,
              };
            }
            return {
              ok: true,
              reply: 'Anotado! Segue a cotação atualizada da loja.',
              modelId: 'qwen2.5:3b',
              routingMode: 'AUTO',
              credentialScope: 'company',
              promptTokens: 145,
              completionTokens: 24,
              totalTokens: 169,
              latencyMs: 22,
            };
          },
        },
        [require.resolve('../services/ai.service')]: null,
      },
      async () => {
        const aiService = require('../services/ai.service');

        const clientA = `sandbox_a_${suffix}`;
        const clientB = `sandbox_b_${suffix}`;
        const clientEsc = `sandbox_esc_${suffix}`;

        // 1. Multi-turn persistence in PostgreSQL across simulated restart (cache clear)
        const rA1 = await aiService.testAIConnection({
          companyId,
          storeId: storeAId,
          clientSessionId: clientA,
          agentName: 'Camila',
          message: 'Quero 100 cimentos',
          history: [],
        });
        assert.equal(rA1.ok, true);
        assert.equal(rA1.storeId, storeAId);
        assert.equal(rA1.needsHuman, false);
        assert.equal(rA1.operationalState.totals.productsSubtotalCents, 219000);
        assert.equal(rA1.operationalReasoning.clientWrote, 'Quero 100 cimentos');
        assert.ok(rA1.operationalReasoning.understood.recognizedProducts.length >= 1);
        assert.ok(rA1.operationalReasoning.retrievedContext.storeId === storeAId);
        assert.ok(Array.isArray(rA1.operationalReasoning.toolsCalled));
        assert.equal(rA1.operationalReasoning.validation.authorized, true);

        // Simulate Node server restart by wiping in-memory caches
        conversationMemoryEngine.clearOperationalStateCache();
        aiService.clearResponseCache();

        const rA2 = await aiService.testAIConnection({
          companyId,
          storeId: storeAId,
          clientSessionId: clientA,
          agentName: 'Camila',
          message: 'quero 1000 tijolos de 12 furos e os cimentos quanto fica?',
          history: [
            { role: 'user', content: 'Quero 100 cimentos' },
            { role: 'assistant', content: rA1.response },
          ],
        });
        assert.equal(rA2.ok, true);
        assert.equal(rA2.needsHuman, false);
        assert.equal(rA2.operationalState.cartItems.length, 2);
        assert.equal(rA2.operationalState.totals.productsSubtotalCents, 309000); // 2190.00 + 900.00
        assert.ok(rA2.operationalReasoning.retrievedContext.priorCartItems.length === 1);

        // 2. Store B uses Store B price (R$ 34,50 -> R$ 3.450,00) & must NEVER see Store A cart/catalog
        const rB1 = await aiService.testAIConnection({
          companyId,
          storeId: storeBId,
          clientSessionId: clientB,
          agentName: 'Camila Beta',
          message: 'Quero 100 cimentos',
          history: [],
        });
        assert.equal(rB1.ok, true);
        assert.equal(rB1.storeId, storeBId);
        assert.equal(rB1.operationalState.totals.productsSubtotalCents, 345000);
        assert.equal(rB1.operationalState.cartItems.length, 1);
        assert.match(rB1.operationalState.cartItems[0].name, /BETA/i);

        // 3. Concurrency across Loja A & Loja B simultaneously
        const [concA, concB] = await Promise.all([
          aiService.testAIConnection({
            companyId,
            storeId: storeAId,
            clientSessionId: `${clientA}_conc`,
            agentName: 'Camila',
            message: 'Quero 10 cimentos',
            history: [],
          }),
          aiService.testAIConnection({
            companyId,
            storeId: storeBId,
            clientSessionId: `${clientB}_conc`,
            agentName: 'Camila Beta',
            message: 'Quero 10 cimentos',
            history: [],
          }),
        ]);
        assert.equal(concA.operationalState.totals.productsSubtotalCents, 21900);
        assert.equal(concB.operationalState.totals.productsSubtotalCents, 34500);

        // 4. Short messages & delivery question MUST NOT escalate; explicit human request MUST escalate
        for (const shortMsg of ['1000', 'sim', 'pode ser', 'quero esse', 'quanto fica?', 'G', 'entrega, como funciona']) {
          const shortRes = await aiService.testAIConnection({
            companyId,
            storeId: storeAId,
            clientSessionId: clientEsc,
            agentName: 'Camila',
            message: shortMsg,
            history: [{ role: 'assistant', content: 'Anotado: 100x CIMENTO ALFA 50KG. Deseja entrega?' }],
          });
          assert.equal(shortRes.needsHuman, false, `Message "${shortMsg}" should NOT falsely escalate`);
        }

        const explicitHuman = await aiService.testAIConnection({
          companyId,
          storeId: storeAId,
          clientSessionId: `${clientEsc}_human`,
          agentName: 'Camila',
          message: 'quero falar com um atendente humano por favor',
          history: [],
        });
        assert.equal(explicitHuman.needsHuman, true);
        assert.equal(explicitHuman.circuitBreakerTriggered, true);
        assert.equal(explicitHuman.circuitBreakerReason, 'customer_requested_human');

        const missingCatalog = await aiService.testAIConnection({
          companyId,
          storeId: storeAId,
          clientSessionId: `${clientEsc}_unknown`,
          agentName: 'Camila',
          message: 'vocês vendem piscina de fibra olímpica?',
          history: [],
        });
        assert.equal(missingCatalog.needsHuman, true);

        // 5. Verify sandbox session listing & reset in PostgreSQL
        const sessionsList = await conversationMemoryEngine.listResumableConversationsForSandbox({
          companyId,
          storeId: storeAId,
        });
        assert.ok(sessionsList.sandboxSessions.some((s) => s.clientSessionId === clientA));
        await conversationMemoryEngine.resetOperationalConversationState({
          companyId,
          sessionId: `sandbox:${storeAId}`,
          contactId: clientA,
        });
        const afterReset = await conversationMemoryEngine.listResumableConversationsForSandbox({
          companyId,
          storeId: storeAId,
        });
        assert.equal(afterReset.sandboxSessions.some((s) => s.clientSessionId === clientA), false);
      }
    );
  } finally {
    await query('DELETE FROM ai_conversation_memory WHERE company_id = $1', [companyId]).catch(() => {});
    await query('DELETE FROM products WHERE company_id = $1', [companyId]).catch(() => {});
    await query('DELETE FROM ai_stores WHERE company_id = $1', [companyId]).catch(() => {});
    conversationMemoryEngine.clearOperationalStateCache();
  }
});
