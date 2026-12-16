'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const quickReplyCapability = require('../services/quickReplyCapability');
const catalogPricingEngine = require('../services/catalogPricingEngine');
const aiService = require('../services/ai.service');

test('Universal niche-agnostic Quick Reply retrieval & store isolation (fashion, clinic, hardware)', async () => {
  const quickReplies = [
    {
      id: 'qr_moda_1',
      companyId: 'tenant_multi',
      storeId: 'store_moda',
      title: 'TROCA E DEVOLUCAO',
      category: 'POLITICAS',
      content: 'Trocamos peças em até 7 dias com etiqueta intacta.',
      items: [
        { type: 'text', value: 'Trocamos peças em até 7 dias com etiqueta intacta.' },
        { type: 'audio', value: '/uploads/quick_replies/troca_audio.ogg' },
      ],
      tags: ['troca', 'devolucao', 'moda'],
    },
    {
      id: 'qr_clinica_1',
      companyId: 'tenant_multi',
      storeId: 'store_clinica',
      title: 'CLAREAMENTO LASER',
      category: 'SERVICOS',
      content: 'Sessão completa de clareamento a laser por R$ 890,00 com avaliação inclusa.',
      aiMemory: 'Clareamento dental profissional sem sensibilidade em 1 hora.',
      items: [
        { type: 'text', value: 'Sessão completa de clareamento a laser por R$ 890,00 com avaliação inclusa.' },
        { type: 'image', value: '/uploads/quick_replies/clareamento.png', caption: 'Antes e depois' },
      ],
      tags: ['clareamento', 'odonto', 'laser'],
    },
    {
      id: 'qr_bet_1',
      companyId: 'tenant_multi',
      storeId: 'store_obras',
      title: 'BETONEIRA',
      category: 'SCRIPTS',
      content: 'Betoneira CSM 400L está saindo por R$ 2.999,00 na promoção!',
      items: [
        { type: 'image', value: '/uploads/quick_replies/betoneira_2.png', caption: 'Betoneira CSM 400L' },
      ],
      tags: ['betoneira', 'csm', '400l'],
    },
  ];

  // Store Moda asks about troca -> gets qr_moda_1, NEVER qr_clinica_1 or qr_bet_1
  const modaMatch = await quickReplyCapability.findRelevantQuickRepliesForContext({
    message: 'Como funciona a troca se não servir?',
    companyId: 'tenant_multi',
    storeId: 'store_moda',
    quickReplies,
  });
  assert.equal(modaMatch.bestMatch?.id, 'qr_moda_1');
  assert.equal(modaMatch.relevantMatches.some((m) => m.id === 'qr_clinica_1'), false);

  // Store Clinica asks about clareamento -> gets qr_clinica_1 AND catalogPricing prices it via secondary QR extraction
  const clinicaMatch = await quickReplyCapability.findRelevantQuickRepliesForContext({
    message: 'Quero 2 sessões de clareamento laser e ver foto',
    companyId: 'tenant_multi',
    storeId: 'store_clinica',
    quickReplies,
  });
  assert.equal(clinicaMatch.bestMatch?.id, 'qr_clinica_1');
  assert.equal(clinicaMatch.bestMatch?.selectedMediaItem?.type, 'image');

  const clinicaPricing = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 2 clareamento laser',
    dbProducts: [],
    quickReplies: quickReplyCapability.filterQuickRepliesForStore(quickReplies, { companyId: 'tenant_multi', storeId: 'store_clinica' }),
    store: { id: 'store_clinica', company_id: 'tenant_multi' },
    strictStoreIsolation: true,
  });
  assert.equal(clinicaPricing.matchedItems.length, 1);
  assert.equal(clinicaPricing.matchedItems[0].lineTotalCents, 178000);
});

test('Official WhatsApp Catalog / DB product price overrides older Quick Reply promo price while keeping QR media reusable', () => {
  const dbProducts = [
    { id: 'wa_bet_400l', store_id: 'store_obras', name: 'BETONEIRA - CSM - 400L', price: 3499.0, category: 'WhatsApp Business' },
  ];
  const quickReplies = [
    {
      id: 'qr_bet_1',
      companyId: 'default',
      storeId: 'store_obras',
      title: 'BETONEIRA',
      content: 'Betoneira CSM 400L está saindo por R$ 2.999,00 na promoção!',
      items: [{ type: 'image', value: '/uploads/quick_replies/betoneira_2.png', caption: 'Foto real' }],
    },
  ];

  // Authoritative WhatsApp Catalog price (R$ 3.499,00) MUST win over QR R$ 2.999,00
  const pricing = catalogPricingEngine.analyzeMessagePricing({
    message: 'Tem betoneira também?',
    dbProducts,
    quickReplies,
    store: { id: 'store_obras' },
    strictStoreIsolation: true,
  });
  assert.equal(pricing.matchedItems.length, 1);
  assert.equal(pricing.matchedItems[0].name, 'BETONEIRA - CSM - 400L');
  assert.equal(pricing.matchedItems[0].unitPriceCents, 349900);
  assert.equal(pricing.isUnknownCatalogRequest, false);

  // Reusable Quick Reply memory still makes betoneira_2.png available inside prompt
  const prompt = aiService.compileSystemPrompt(
    { name: 'Camila', role: 'Consultora' },
    { id: 'store_obras', name: 'Depósito Teste', aiConfig: { memorySettings: { enabled: false } } },
    {
      isTest: true,
      message: 'tem betoneira e foto?',
      verifiedQuickReplies: quickReplies,
      matchedCapability: { id: 'qr_bet_1', title: 'BETONEIRA', quickReply: quickReplies[0] },
      history: [{ role: 'user', content: 'tem betoneira?' }],
    }
  );
  assert.match(prompt, /betoneira_2\.png/);
  assert.match(prompt, /MEMÓRIA REUTILIZÁVEL/);
});

test('WebCatalogExtractor preserves existing store products and does not inject hardcoded fallback when WebBridge is empty', async () => {
  const webBridgeSessionManager = require('../services/webbridge/WebBridgeSessionManager');
  const productRepository = require('../src/data/repositories/productRepository');
  const webCatalogExtractor = require('../services/webbridge/WebCatalogExtractor');

  const origExecute = webBridgeSessionManager.executeOnPage;
  const origListProducts = productRepository.listProducts;
  const origUpsert = productRepository.upsertProduct;
  const origDelete = productRepository.deleteProduct;
  const origUpdateStats = webBridgeSessionManager.updateSyncStats;

  const existingModaProducts = [
    { id: 'moda_vestido_1', company_id: 'tenant_b', store_id: 'store_moda', name: 'VESTIDO MIDI LINHO', price: 249.9 },
  ];
  let upsertedCount = 0;
  let deletedCount = 0;

  webBridgeSessionManager.executeOnPage = async () => [];
  productRepository.listProducts = async ({ companyId, storeId }) => {
    assert.equal(companyId, 'tenant_b');
    assert.equal(storeId, 'store_moda');
    return existingModaProducts;
  };
  productRepository.upsertProduct = async () => {
    upsertedCount += 1;
  };
  productRepository.deleteProduct = async () => {
    deletedCount += 1;
  };
  webBridgeSessionManager.updateSyncStats = () => {};

  try {
    const res = await webCatalogExtractor.extractCatalog('sess_moda', 'tenant_b', {
      storeId: 'store_moda',
      phone: '5511999990000',
    });
    assert.equal(res.success, false);
    assert.equal(res.reason, 'webbridge_not_authenticated_or_empty');
    assert.equal(res.extracted, 0);
    assert.equal(res.upserted, 0);
    assert.equal(res.total, 1);
    assert.equal(res.products[0].name, 'VESTIDO MIDI LINHO');
    assert.equal(upsertedCount, 0);
    assert.equal(deletedCount, 0);
  } finally {
    webBridgeSessionManager.executeOnPage = origExecute;
    productRepository.listProducts = origListProducts;
    productRepository.upsertProduct = origUpsert;
    productRepository.deleteProduct = origDelete;
    webBridgeSessionManager.updateSyncStats = origUpdateStats;
  }
});

test('findRelevantQuickRepliesForContext prioritizes current turn product over prior turn history', async () => {
  const quickReplyCapability = require('../services/quickReplyCapability');
  const quickReplies = [
    {
      id: 'qr_churras',
      companyId: 'default',
      storeId: 'store_vista_alegre',
      title: 'CHURRAS',
      content: 'Churrasqueira pré-moldada R$ 990,00',
      tags: ['churrasqueira', 'tijolo'],
      items: [{ type: 'image', value: '/uploads/quick_replies/churras_1.png', caption: 'Churrasqueira' }],
    },
    {
      id: 'qr_betoneira',
      companyId: 'default',
      storeId: 'store_vista_alegre',
      title: 'BETONEIRA',
      content: 'Betoneira 400L R$ 2.999,00',
      tags: ['betoneira', 'foto'],
      items: [{ type: 'image', value: '/uploads/quick_replies/betoneira_2.png', caption: 'Foto Betoneira' }],
    },
  ];

  const { bestMatch } = await quickReplyCapability.findRelevantQuickRepliesForContext({
    message: 'manda foto da betoneira',
    history: [{ role: 'user', content: 'Ola, queria 1000 tijolos de 12 furos e uma churrasqueira como fica?' }],
    companyId: 'default',
    storeId: 'store_vista_alegre',
    quickReplies,
  });
  assert.ok(bestMatch, 'Expected bestMatch to resolve');
  assert.equal(bestMatch.title, 'BETONEIRA');
});

test('Dual-price tier: quotes higher standard catalog price initially and unlocks lower Quick Reply promo price on discount negotiation', () => {
  const catalogPricingEngine = require('../services/catalogPricingEngine');

  const dbProducts = [
    { id: 'wa_bet_400', store_id: 'store_obras', name: 'BETONEIRA - CSM - 400L', price: 3499.0, stock: 4, unit: 'un' },
  ];
  const quickReplies = [
    {
      id: 'qr_bet_promo',
      companyId: 'default',
      storeId: 'store_obras',
      title: 'BETONEIRA',
      content: 'Condição especial Betoneira 400L R$ 2.999,00 à vista',
      items: [{ type: 'image', value: '/uploads/quick_replies/betoneira_2.png', caption: 'Foto real' }],
    },
  ];

  // Turn 1: Normal inquiry -> quotes higher standard price (R$ 3.499,00), holds promo for negotiation
  const initialQuote = catalogPricingEngine.analyzeMessagePricing({
    message: 'Tem betoneira também? Quero 1 betoneira',
    dbProducts,
    quickReplies,
    store: { id: 'store_obras' },
    strictStoreIsolation: true,
  });
  assert.equal(initialQuote.matchedItems.length, 1);
  assert.equal(initialQuote.matchedItems[0].unitPriceCents, 349900);
  assert.equal(initialQuote.matchedItems[0].standardUnitPriceCents, 349900);
  assert.equal(initialQuote.matchedItems[0].promoUnitPriceCents, 299900);
  assert.equal(initialQuote.matchedItems[0].promoApplied, false);
  assert.equal(initialQuote.discountCents, 0);
  assert.match(initialQuote.promptBlock, /preço padrão para atendimento inicial/);
  assert.match(initialQuote.promptBlock, /2\.999,00/);

  // Turn 2: Customer negotiates price -> unlocks lower authorized promo price (R$ 2.999,00)
  const promoQuote = catalogPricingEngine.analyzeMessagePricing({
    message: 'tá caro, tem desconto ou promoção na betoneira?',
    dbProducts,
    quickReplies,
    store: { id: 'store_obras' },
    priorState: {
      updatedAt: new Date().toISOString(),
      cartItems: initialQuote.activeCartItems,
    },
    strictStoreIsolation: true,
  });
  assert.equal(promoQuote.matchedItems.length, 1);
  assert.equal(promoQuote.matchedItems[0].unitPriceCents, 299900);
  assert.equal(promoQuote.matchedItems[0].standardUnitPriceCents, 349900);
  assert.equal(promoQuote.matchedItems[0].promoUnitPriceCents, 299900);
  assert.equal(promoQuote.matchedItems[0].promoApplied, true);
  assert.equal(promoQuote.discountCents, 50000);
  assert.equal(promoQuote.promoApplied, true);

  const reconciled = catalogPricingEngine.reconcilePricingReply(
    'De R$ 3.499,00 por R$ 2.999,00 na condição promocional!',
    promoQuote
  );
  assert.equal(reconciled, 'De R$ 3.499,00 por R$ 2.999,00 na condição promocional!');
});

test('Dual-price tier: niche-agnostic Quick Reply with two prices (higher standard vs lower promo)', () => {
  const catalogPricingEngine = require('../services/catalogPricingEngine');

  const quickReplies = [
    {
      id: 'qr_vestido',
      companyId: 'tenant_moda',
      storeId: 'store_boutique',
      title: 'VESTIDO LINHO',
      content: 'Vestido Linho Premium de R$ 450,00 por R$ 380,00 no Pix',
      tags: ['vestido', 'linho'],
    },
  ];

  const standard = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quanto custa o vestido linho?',
    quickReplies,
    store: { id: 'store_boutique', company_id: 'tenant_moda' },
    strictStoreIsolation: true,
  });
  assert.equal(standard.matchedItems.length, 1);
  assert.equal(standard.matchedItems[0].unitPriceCents, 45000);
  assert.equal(standard.matchedItems[0].promoUnitPriceCents, 38000);
  assert.equal(standard.matchedItems[0].promoApplied, false);

  const discounted = catalogPricingEngine.analyzeMessagePricing({
    message: 'E no vestido linho, tem desconto no pix?',
    quickReplies,
    store: { id: 'store_boutique', company_id: 'tenant_moda' },
    strictStoreIsolation: true,
  });
  assert.equal(discounted.matchedItems.length, 1);
  assert.equal(discounted.matchedItems[0].unitPriceCents, 38000);
  assert.equal(discounted.matchedItems[0].standardUnitPriceCents, 45000);
  assert.equal(discounted.matchedItems[0].promoApplied, true);
  assert.equal(discounted.discountCents, 7000);
});
