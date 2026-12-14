'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const catalogPricingEngine = require('../services/catalogPricingEngine');
const aiLocalBrainService = require('../services/aiLocalBrainService');
const agentBehaviorCompiler = require('../src/ai/agents/engine/agentBehaviorCompiler');

const GENERIC_CONSTRUCTION_MARKDOWN = `
| Produto | Preço | Unidade |
| --- | --- | --- |
| Tijolo 12 furos | R$ 900,00 | milheiro |
| Tijolo 9 furos | R$ 850,00 | milheiro |
| Tijolo 8 furos | R$ 780,00 | milheiro |
| Bloco 10 | R$ 134,99 | 100 un |
| Bloco 15 | R$ 185,00 | 100 un |
| Bloco 20 | R$ 210,00 | 100 un |
| Telha | R$ 2,44 | unidade |
| Caixa d'água 1.000L | R$ 250,00 | unidade |
| Caixa d'água 2.000L | R$ 499,87 | unidade |
| Caixa d'água 5.000L | R$ 1.699,85 | unidade |
| Caixa d'água 10.000L | R$ 2.999,77 | unidade |
| Cimento | R$ 21,90 | saco |
| Areia | R$ 100,00 | m³ |
| Brita | R$ 130,00 | m³ |
| Caminhão de areia | R$ 700,00 | caminhão |
| Caminhão de brita | R$ 850,00 | caminhão |
`;

const FREIGHT_RULES = 'Frete calculado entre 7% e 8% do subtotal dos produtos, com mínimo de R$ 30,00 e máximo de R$ 1.000,00.';

test('catalogPricingEngine: parses markdown catalog dynamically and calculates unit/saco exact total (10 cimentos)', () => {
  const res = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 10 cimentos',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: FREIGHT_RULES },
  });

  assert.equal(res.catalogCount, 16);
  assert.equal(res.matchedItems.length, 1);
  assert.equal(res.matchedItems[0].name, 'Cimento');
  assert.equal(res.matchedItems[0].quantity, 10);
  assert.equal(res.matchedItems[0].lineTotal, 219.00);
  assert.equal(res.productsSubtotal, 219.00);
  assert.ok(res.freight && res.freight.amount >= 30, 'Freight minimum R$ 30 applies when 7-8% < 30');
  assert.equal(res.isUnknownCatalogRequest, false);
  assert.match(res.promptBlock, /R\$ 219,00/);
});

test('catalogPricingEngine: handles fractional milheiro & centena math accurately', () => {
  const bricks = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 100 tijolos de 8 furos e 100 tijolos de 9 furos',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: FREIGHT_RULES },
  });

  assert.equal(bricks.matchedItems.length, 2);
  assert.equal(bricks.matchedItems[0].lineTotal, 78.00);
  assert.equal(bricks.matchedItems[1].lineTotal, 85.00);
  assert.equal(bricks.productsSubtotal, 163.00);

  const blocks = catalogPricingEngine.analyzeMessagePricing({
    message: 'Preciso de 250 blocos 15',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: FREIGHT_RULES },
  });
  assert.equal(blocks.matchedItems.length, 1);
  assert.equal(blocks.matchedItems[0].name, 'Bloco 15');
  assert.equal(blocks.matchedItems[0].lineTotal, 462.50);

  const twoMil = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 2 mil tijolos 8 furos',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: FREIGHT_RULES },
  });
  assert.equal(twoMil.matchedItems[0].lineTotal, 1560.00);
  assert.ok(twoMil.freight);
  assert.ok(twoMil.freight.amount >= 1560 * 0.07 && twoMil.freight.amount <= 1560 * 0.08);
  assert.notEqual(Math.round(twoMil.freight.amount * 100) % 100, 0, 'Freight must not be exact .00 round number inside range');
});

test('catalogPricingEngine: lists ambiguous variants for 50 tijolos with exact pre-calculated prices', () => {
  const res = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 50 tijolos, quais tijolos têm?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });

  assert.equal(res.ambiguousMatches.length, 1);
  assert.equal(res.ambiguousMatches[0].requestedQuantity, 50);
  assert.equal(res.ambiguousMatches[0].variants.length, 3);
  const byName = Object.fromEntries(res.ambiguousMatches[0].variants.map((v) => [v.name, v.lineTotal]));
  assert.equal(byName['Tijolo 8 furos'], 39.00);
  assert.equal(byName['Tijolo 9 furos'], 42.50);
  assert.equal(byName['Tijolo 12 furos'], 45.00);
  assert.equal(res.isUnknownCatalogRequest, false);
});

test('catalogPricingEngine: does not confuse product capacity (5.000L) with order quantity', () => {
  const res = catalogPricingEngine.analyzeMessagePricing({
    message: "Qual o valor da caixa d'água de 5.000L?",
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });

  assert.equal(res.matchedItems.length, 1);
  assert.equal(res.matchedItems[0].name, "Caixa d'água 5.000L");
  assert.equal(res.matchedItems[0].quantity, 1);
  assert.equal(res.matchedItems[0].lineTotal, 1699.85);
});

test('catalogPricingEngine: detects uncataloged products without false-triggering on greetings or site/instagram queries', () => {
  const missing = catalogPricingEngine.analyzeMessagePricing({
    message: 'Vocês têm betoneira? Quanto custa uma betoneira?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  assert.equal(missing.isUnknownCatalogRequest, true);
  assert.ok(missing.missingItems.some((m) => m.includes('betoneira')));
  assert.match(missing.promptBlock, /ALERTA: PRODUTO FORA DO CATÁLOGO/);

  const siteInsta = catalogPricingEngine.analyzeMessagePricing({
    message: 'Vocês têm site e Instagram?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  assert.equal(siteInsta.isUnknownCatalogRequest, false);
  assert.deepEqual(siteInsta.missingItems, []);

  const deliveryInfo = catalogPricingEngine.analyzeMessagePricing({
    message: 'Vocês entregam em Ribeirão das Neves?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  assert.equal(deliveryInfo.isUnknownCatalogRequest, false);

  const greeting = catalogPricingEngine.analyzeMessagePricing({
    message: 'Oi, bom dia!',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  assert.equal(greeting.isUnknownCatalogRequest, false);
});

test('catalogPricingEngine: 100% store-agnostic across completely different segments (fashion store DB rows)', () => {
  const fashionDb = [
    { id: 10, name: 'Camiseta Básica Algodão', price: 59.90, unit: 'un', stock: 40 },
    { id: 11, name: 'Calça Jeans Slim', price: 149.90, unit: 'un', stock: 15 },
  ];

  const match = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 3 camisetas básicas algodão e 1 calça jeans slim',
    dbProducts: fashionDb,
    agent: { rules: '' },
  });

  assert.equal(match.matchedItems.length, 2);
  assert.equal(match.productsSubtotal, 329.60);
  assert.equal(match.freight, null, 'No freight rule configured for fashion store');

  const missingFashion = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quanto custa uma jaqueta de couro?',
    dbProducts: fashionDb,
  });
  assert.equal(missingFashion.isUnknownCatalogRequest, true);
  assert.ok(missingFashion.missingItems[0].includes('jaqueta'));
});

test('agentBehaviorCompiler: preserves Ficha de Pedido and prices without mid-sentence chopping under short_natural', () => {
  const orderSheet = [
    'FICHA DE PEDIDO',
    'Nome: João da Silva',
    'Telefone: 31999998888',
    'Itens:',
    '• Cimento × 10 = R$ 219,00',
    '• Tijolo 8 furos × 100 = R$ 78,00',
    'Valor dos Produtos: R$ 297,00',
    'Frete: R$ 30,00',
    'Total do Pedido: R$ 327,00',
    'Forma de Pagamento: PIX à vista',
  ].join('\n');

  const out = agentBehaviorCompiler.enforceCompiledResponseBudget(orderSheet, {
    responseStyle: 'short_natural',
    tone: 'objetivo',
  });

  assert.ok(out.includes('\n'), 'Order sheet newlines must be preserved');
  assert.ok(out.includes('Total do Pedido: R$ 327,00'));
  assert.ok(!out.endsWith('...'), 'Order sheet must never be chopped mid-text');

  const priceMsg = 'O cimento está saindo por R$ 21,90 o saco e 10 sacos ficam em R$ 219,00. O frete estimado fica em R$ 30,00, totalizando R$ 249,00. Como prefere pagar, PIX ou cartão?';
  const priceOut = agentBehaviorCompiler.enforceCompiledResponseBudget(priceMsg, {
    responseStyle: 'short_natural',
  });
  assert.ok(priceOut.includes('R$ 249,00'), 'Price totals must not be truncated');
});

test('catalogPricingEngine: handles freight city query, mixed catalog+missing order, multi-line freight rules, and DB unit-vs-milheiro scale mismatch', () => {
  const multiLineRules = [
    'Entrega rápida em toda a região metropolitana.',
    'Frete: entre 7% e 8% do subtotal dos produtos, mínimo de R$ 30,00 e máximo de R$ 1.000,00.',
  ].join('\n');

  const freightCity = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quanto custa o frete para Ribeirão das Neves?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: multiLineRules },
  });
  assert.equal(freightCity.isUnknownCatalogRequest, false);
  assert.deepEqual(freightCity.missingItems, []);

  const mixedOrder = catalogPricingEngine.analyzeMessagePricing({
    message: 'Quero 10 cimentos e 1 betoneira',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: multiLineRules },
  });
  assert.equal(mixedOrder.matchedItems.length, 1);
  assert.equal(mixedOrder.matchedItems[0].lineTotal, 219.00);
  assert.ok(mixedOrder.freight && mixedOrder.freight.amount === 30.00, 'minAmount 30 must be parsed even when entrega appears earlier');
  assert.deepEqual(mixedOrder.missingItems, ['betoneira']);
  assert.match(mixedOrder.promptBlock, /R\$ 219,00/);
  assert.match(mixedOrder.promptBlock, /ALERTA: PRODUTO FORA DO CATÁLOGO DA LOJA/);
  assert.match(mixedOrder.promptBlock, /betoneira/);

  const temMixed = catalogPricingEngine.analyzeMessagePricing({
    message: 'Vocês têm cimento e betoneira?',
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN, rules: multiLineRules },
  });
  assert.equal(temMixed.matchedItems.length, 1);
  assert.deepEqual(temMixed.missingItems, ['betoneira']);
  assert.match(temMixed.promptBlock, /betoneira/);

  assert.equal(
    catalogPricingEngine.parseFreightRule({ agent: { rules: 'Entrega 100% garantida no prazo.' } }),
    null,
    'Non-freight 100% SLA sentence must not become 100% freight'
  );

  const merged = catalogPricingEngine.mergeCatalogSources({
    dbProducts: [{ id: 1, name: 'Tijolo 8 furos', price: 0.78, unit: 'un', stock: 5000 }],
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  const brick = merged.find((i) => i.normName === 'tijolo 8 furos');
  assert.equal(brick.price, 0.78);
  assert.equal(brick.multiplierBase, 1, 'DB unit price must not inherit milheiro 1000 divisor');

  const followUpVariants = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero 100 de 8 e 100 de 9',
    history: [
      { role: 'user', content: 'quero 50 tijolos' },
      { role: 'assistant', content: 'Temos Tijolo 12 furos, Tijolo 9 furos e Tijolo 8 furos. Qual prefere?' },
    ],
    agent: { products: GENERIC_CONSTRUCTION_MARKDOWN },
  });
  assert.equal(followUpVariants.matchedItems.length, 2);
  assert.equal(followUpVariants.productsSubtotal, 163.00);
});

test('catalogPricingEngine & aiLocalBrainService: mixed resolved + ambiguous items quote resolved and list brick options without stock leak', async () => {
  const agent = {
    name: 'Camila',
    role: 'Assistente de Vendas — Depósito Vista Alegre',
    products: GENERIC_CONSTRUCTION_MARKDOWN,
  };
  const store = { id: 'store_vista_alegre', name: 'Depósito Vista Alegre' };

  const pricing = catalogPricingEngine.analyzeMessagePricing({
    message: 'queria 50 cimentos e 200 tijolos',
    agent,
  });
  assert.equal(pricing.matchedItems.length, 1);
  assert.equal(pricing.matchedItems[0].quantity, 50);
  assert.equal(pricing.matchedItems[0].lineTotal, 1095.00);
  assert.equal(pricing.ambiguousMatches.length, 1);
  assert.equal(pricing.ambiguousMatches[0].requestedQuantity, 200);
  assert.equal(pricing.ambiguousMatches[0].variants.length, 3);

  const reply = await aiLocalBrainService.synthesizeIntelligentPersonaResponse({
    agent,
    store,
    message: 'queria 50 cimentos e 200 tijolos',
    history: [],
    companyId: null,
  });
  assert.match(reply, /1\.095,00/);
  assert.match(reply, /180,00/);
  assert.match(reply, /170,00/);
  assert.match(reply, /156,00/);
  assert.match(reply, /prefere/i);
  assert.doesNotMatch(reply, /Quantas unidades/i);
  assert.doesNotMatch(reply, /unidades dispon[ií]veis/i);
});

test('catalogPricingEngine: reconciles multi-message and cross-turn brick disambiguation while keeping quantity', () => {
  const agent = { products: GENERIC_CONSTRUCTION_MARKDOWN };

  const combined = catalogPricingEngine.analyzeMessagePricing({
    message: 'queria 50 cimentos e 200 tijolos\nde 8 furos',
    agent,
  });
  assert.equal(combined.ambiguousMatches.length, 0);
  assert.equal(combined.matchedItems.length, 2);
  assert.equal(combined.productsSubtotal, 1251.00);

  const crossTurn = catalogPricingEngine.analyzeMessagePricing({
    message: 'de 8 furos',
    history: [
      { role: 'user', content: 'queria 50 cimentos e 200 tijolos' },
      { role: 'assistant', content: 'Para 200 tijolos, temos 12 furos, 9 furos e 8 furos. Qual modelo você prefere?' },
    ],
    agent,
  });
  assert.equal(crossTurn.matchedItems.length, 1);
  assert.match(crossTurn.matchedItems[0].name, /Tijolo 8 furos/i);
  assert.equal(crossTurn.matchedItems[0].quantity, 200);
  assert.equal(crossTurn.matchedItems[0].lineTotal, 156.00);
});

test('aiLocalBrainService: greeting avoids repeating store name when already present in role', async () => {
  const reply = await aiLocalBrainService.synthesizeIntelligentPersonaResponse({
    agent: {
      name: 'Camila',
      role: 'Assistente de Vendas — Depósito Vista Alegre',
      products: GENERIC_CONSTRUCTION_MARKDOWN,
    },
    store: { id: 'store_vista_alegre', name: 'Depósito Vista Alegre' },
    message: 'boa tarde',
    history: [],
    companyId: null,
  });
  assert.match(reply, /Camila/i);
  assert.doesNotMatch(reply, /Dep[oó]sito Vista Alegre\s+da\s+Dep[oó]sito Vista Alegre/i);
});

test('catalogPricingEngine: whole-token cimento does not tie with compound substring fibrocimento', () => {
  const dbProducts = [
    { id: 'p1', name: 'CIMENTO LIZ - CP4', price: 21.9, unit: 'saco' },
    { id: 'p2', name: 'TELHA FIBROCIMENTO 2,44 x 1,10m', price: 58.0, unit: 'un' },
    { id: 'p3', name: 'TIJOLO 12 FUROS', price: 900, unit: 'milheiro' },
    { id: 'p4', name: 'TIJOLO 9 FUROS', price: 850, unit: 'milheiro' },
    { id: 'p5', name: 'TIJOLO 8 FUROS', price: 780, unit: 'milheiro' },
  ];

  const mixed = catalogPricingEngine.analyzeMessagePricing({
    message: 'queria 50 cimentos e 200 tijolos',
    dbProducts,
  });
  assert.equal(mixed.matchedItems.length, 1);
  assert.equal(mixed.matchedItems[0].name, 'CIMENTO LIZ - CP4');
  assert.equal(mixed.matchedItems[0].lineTotal, 1095.0);
  assert.equal(mixed.ambiguousMatches.length, 1);
  assert.equal(mixed.ambiguousMatches[0].variants.length, 3);

  const combined = catalogPricingEngine.analyzeMessagePricing({
    message: 'queria 50 cimentos e 200 tijolos\nde 8 furos',
    dbProducts,
  });
  assert.equal(combined.ambiguousMatches.length, 0);
  assert.equal(combined.matchedItems.length, 2);
  assert.equal(combined.productsSubtotal, 1251.0);
});

test('catalogPricingEngine: splits multi-message order with question marks & tambem cleanly without bleeding brick qty to churrasqueira', () => {
  const dbProducts = [
    { id: 'p1', name: 'CIMENTO LIZ - CP4', price: 21.9, unit: 'saco' },
    { id: 'p2', name: 'TIJOLO 12 FUROS', price: 900, unit: 'milheiro' },
    { id: 'p3', name: 'TIJOLO 9 FUROS', price: 850, unit: 'milheiro' },
    { id: 'p4', name: 'TIJOLO 8 FUROS', price: 780, unit: 'milheiro' },
    { id: 'p5', name: 'CHURRASQUEIRA - PRÉ-MOLDADA', price: 990, unit: 'unidade' },
  ];

  const multiMsg = [
    'oi, tudo bem ?',
    'queria comprar 10 cimentos e 100 tijolos',
    'queria também uma churrasqueira trio tem ? quanto fica ?',
  ].join('\n');

  const pricing = catalogPricingEngine.analyzeMessagePricing({
    message: multiMsg,
    dbProducts,
  });

  const cimento = pricing.matchedItems.find((m) => /CIMENTO/i.test(m.name));
  const churrasqueira = pricing.matchedItems.find((m) => /CHURRASQUEIRA/i.test(m.name));
  assert.ok(cimento, 'Cimento must match');
  assert.equal(cimento.quantity, 10);
  assert.equal(cimento.lineTotal, 219.0);
  assert.ok(churrasqueira, 'Churrasqueira must match');
  assert.equal(churrasqueira.quantity, 1);
  assert.equal(churrasqueira.lineTotal, 990.0);
  assert.equal(pricing.ambiguousMatches.length, 1);
  assert.equal(pricing.ambiguousMatches[0].requestedQuantity, 100);
  assert.equal(pricing.ambiguousMatches[0].variants.length, 3);
});

test('catalogPricingEngine: exact 4-turn context retention splits "quero 1000 de 12 e os cimentos quanto fica ?" without multiplying Cimento by 1000', () => {
  const dbProducts = [
    { id: 'p1', name: 'CIMENTO', price: 21.9, unit: 'saco' },
    { id: 'p2', name: 'TIJOLO 12 FUROS', price: 900, unit: 'milheiro' },
    { id: 'p3', name: 'TIJOLO 9 FUROS', price: 850, unit: 'milheiro' },
    { id: 'p4', name: 'TIJOLO 8 FUROS', price: 780, unit: 'milheiro' },
  ];

  // Turn 3: customer says "quero mais 100 tijolos"
  const historyTurn3 = [
    { role: 'user', content: 'Boa noite' },
    { role: 'assistant', content: 'Boa noite! Como posso ajudar?' },
    { role: 'user', content: 'quero 100 cimentos' },
    { role: 'assistant', content: 'Anotei 100 sacos de cimento: R$ 2.190,00.' },
  ];

  const turn3 = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero mais 100 tijolos',
    history: historyTurn3,
    dbProducts,
  });

  assert.equal(turn3.ambiguousMatches.length, 1);
  assert.equal(turn3.ambiguousMatches[0].requestedQuantity, 100);
  assert.equal(turn3.carryOverItems.length, 1);
  assert.equal(turn3.carryOverItems[0].name, 'CIMENTO');
  assert.equal(turn3.carryOverItems[0].quantity, 100);

  // Turn 4: customer specifies 1000 of 12 AND asks about the prior cimentos
  const historyTurn4 = [
    ...historyTurn3,
    { role: 'user', content: 'quero mais 100 tijolos' },
    {
      role: 'assistant',
      content: 'Para 100x tijolos temos TIJOLO 12 FUROS: R$ 90,00 | TIJOLO 9 FUROS: R$ 85,00 | TIJOLO 8 FUROS: R$ 78,00. Qual opção você prefere?',
    },
  ];

  const turn4 = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero 1000 de 12 e os cimentos quanto fica ?',
    history: historyTurn4,
    dbProducts,
    agent: { rules: 'Frete entre 7% e 8%' },
  });

  const tijolo12 = turn4.matchedItems.find((m) => /TIJOLO 12/i.test(m.name));
  const cimento = turn4.matchedItems.find((m) => /CIMENTO/i.test(m.name));

  assert.ok(tijolo12, 'TIJOLO 12 FUROS must match');
  assert.equal(tijolo12.quantity, 1000);
  assert.equal(tijolo12.lineTotal, 900.0);

  assert.ok(cimento, 'CIMENTO must match with carried-over 100 qty, NOT 1000');
  assert.equal(cimento.quantity, 100);
  assert.equal(cimento.lineTotal, 2190.0);

  assert.equal(turn4.productsSubtotal, 3090.0);
  assert.ok(turn4.freight && turn4.freight.amount > 0);
  assert.equal(turn4.orderTotal, Number((3090 + turn4.freight.amount).toFixed(2)));
  assert.equal(turn4.isUnknownCatalogRequest, false);
});

test('catalogPricingEngine: protects compound SKU names with "e" while splitting multi-item clauses', () => {
  const dbProducts = [
    { id: 'f1', name: 'Kit Mesa e Cadeira', price: 899.9, unit: 'conjunto' },
    { id: 'f2', name: 'Luminaria Pendente', price: 120.0, unit: 'unidade' },
  ];

  const pricing = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero 2 kit mesa e cadeira e 1 luminaria pendente',
    dbProducts,
  });

  const kit = pricing.matchedItems.find((m) => /Kit Mesa e Cadeira/i.test(m.name));
  const lamp = pricing.matchedItems.find((m) => /Luminaria/i.test(m.name));
  assert.ok(kit, 'Compound SKU name must not be split');
  assert.equal(kit.quantity, 2);
  assert.equal(kit.lineTotal, 1799.8);
  assert.ok(lamp, 'Second item after compound SKU must match');
  assert.equal(lamp.quantity, 1);
  assert.equal(pricing.productsSubtotal, 1919.8);
});
