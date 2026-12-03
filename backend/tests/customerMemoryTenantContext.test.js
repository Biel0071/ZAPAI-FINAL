const test = require('node:test');
const assert = require('node:assert/strict');
const { CustomerMemoryEngine } = require('../src/ai/evolutionary/customerMemoryEngine');

test('customer memory operations require explicit company context before database access', async () => {
  let queryCount = 0;
  const engine = new CustomerMemoryEngine({
    query: async () => {
      queryCount += 1;
      return { rows: [] };
    },
  });

  await assert.rejects(engine.loadCustomerContext({ phone: '5511999990000' }), /Empresa obrigatória/);
  await assert.rejects(engine.upsertAiContextFacts('', '5511999990000', { city: 'Campinas' }), /Empresa obrigatória/);
  await assert.rejects(engine.extractAndSaveFacts({ messageText: 'Moro no Taquaral' }), /Empresa obrigatória/);
  await assert.rejects(engine.saveCustomerFacts({ phone: '5511999990000', facts: { city: 'Campinas' } }), /Empresa obrigatória/);
  assert.equal(queryCount, 0);
});
