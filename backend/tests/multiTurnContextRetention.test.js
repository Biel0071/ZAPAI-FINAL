const test = require('node:test');
const assert = require('node:assert/strict');

const catalogPricingEngine = require('../services/catalogPricingEngine');
const conversationMemoryEngine = require('../services/conversationMemoryEngine');

test('store-agnostic multi-turn retention: fashion store disambiguates size and carries prior items cleanly', () => {
  const dbProducts = [
    { id: 'c1', name: 'CAMISETA BASICA', price: 49.9, unit: 'unidade' },
    { id: 'c2', name: 'CALCA JEANS 40', price: 129.9, unit: 'unidade' },
    { id: 'c3', name: 'CALCA JEANS 42', price: 139.9, unit: 'unidade' },
    { id: 'c4', name: 'CALCA JEANS 44', price: 149.9, unit: 'unidade' },
  ];

  const history = [
    { role: 'user', content: 'oi' },
    { role: 'assistant', content: 'Olá! Em que posso ajudar hoje?' },
    { role: 'user', content: 'quero 2 camisetas' },
    { role: 'assistant', content: 'Anotado: 2x Camiseta Básica = R$ 99,80.' },
    { role: 'user', content: 'quero mais 3 calcas' },
    { role: 'assistant', content: 'Temos Calça Jeans 40 (R$ 389,70), 42 (R$ 419,70) e 44 (R$ 449,70). Qual tamanho prefere?' },
  ];

  const turn4 = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero 4 de 42 e as camisetas quanto fica?',
    history,
    dbProducts,
  });

  const calca42 = turn4.matchedItems.find((m) => /42/.test(m.name));
  const camiseta = turn4.matchedItems.find((m) => /CAMISETA/i.test(m.name));
  assert.ok(calca42, 'Calça 42 must match');
  assert.equal(calca42.quantity, 4);
  assert.equal(calca42.lineTotal, 559.6);

  assert.ok(camiseta, 'Camiseta must match with previous qty 2');
  assert.equal(camiseta.quantity, 2);
  assert.equal(camiseta.lineTotal, 99.8);
  assert.equal(turn4.productsSubtotal, 659.4);
  assert.equal(turn4.isUnknownCatalogRequest, false);

  // Follow-up asking for total ("quanto fica o total?") preserves full basket without missingItems false-positive
  const turn5 = catalogPricingEngine.analyzeMessagePricing({
    message: 'quanto fica o total?',
    history: [
      ...history,
      { role: 'user', content: 'quero 4 de 42 e as camisetas quanto fica?' },
      { role: 'assistant', content: 'Fica 4x CALCA JEANS 42 (R$ 559,60) + 2x CAMISETA BASICA (R$ 99,80) = R$ 659,40.' },
    ],
    dbProducts,
  });
  assert.equal(turn5.productsSubtotal, 659.4);
  assert.equal(turn5.isUnknownCatalogRequest, false);
});

test('reconcilePricingReply allows carry-over item prices mentioned in contextual reply without overwriting', () => {
  const dbProducts = [
    { id: 'p1', name: 'CIMENTO', price: 21.9, unit: 'saco' },
    { id: 'p2', name: 'TIJOLO 12 FUROS', price: 900, unit: 'milheiro' },
    { id: 'p3', name: 'TIJOLO 8 FUROS', price: 780, unit: 'milheiro' },
  ];

  const pricing = catalogPricingEngine.analyzeMessagePricing({
    message: 'quero mais 100 tijolos',
    history: [
      { role: 'user', content: 'quero 100 cimentos' },
      { role: 'assistant', content: '100x Cimento: R$ 2.190,00.' },
    ],
    dbProducts,
  });

  const faithfulContextualReply =
    'Mantendo seus 100 cimentos (R$ 2.190,00), para 100x tijolos temos: TIJOLO 12 FUROS: R$ 90,00 | TIJOLO 8 FUROS: R$ 78,00. Qual prefere?';
  const reconciled = catalogPricingEngine.reconcilePricingReply(faithfulContextualReply, pricing);
  assert.equal(reconciled, faithfulContextualReply);
});

test('compactConversationHistory captures generic multi-store items across 14-turn conversations', () => {
  const longHistory = [
    { role: 'user', content: 'oi, meu nome é Marcos' },
    { role: 'assistant', content: 'Olá Marcos! Como posso ajudar?' },
    { role: 'user', content: 'quero 3 fones bluetooth e 2 carregadores turbo' },
    { role: 'assistant', content: 'Anotado!' },
    { role: 'user', content: 'entregam no bairro Savassi via pix?' },
    { role: 'assistant', content: 'Sim, entregamos na Savassi e aceitamos Pix.' },
    { role: 'user', content: 'tem capa preta?' },
    { role: 'assistant', content: 'Temos capa preta R$ 35,00.' },
    { role: 'user', content: 'coloca 4 capas' },
    { role: 'assistant', content: 'Adicionado!' },
    { role: 'user', content: 'qual o prazo de entrega?' },
    { role: 'assistant', content: 'Hoje à tarde!' },
    { role: 'user', content: 'pode confirmar os itens?' },
    { role: 'assistant', content: 'Claro, segue o resumo.' },
  ];

  const compacted = conversationMemoryEngine.compactConversationHistory(longHistory, {
    maxRecentMessages: 6,
    maxSummaryChars: 340,
  });

  assert.equal(compacted.recentMessages.length, 6);
  assert.equal(compacted.compactedCount, 8);
  assert.match(compacted.rollingSummary, /3 fones/i);
  assert.match(compacted.rollingSummary, /2 carregadores/i);
  assert.match(compacted.rollingSummary, /Savassi/i);
});
