const test = require('node:test');
const assert = require('node:assert/strict');
const { CrossConversationMemory } = require('../src/ai/evolutionary/crossConversationMemory');

test('cross-conversation recall requires company, agent, and WhatsApp session scope', async () => {
  const calls = [];
  const memory = new CrossConversationMemory({
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });

  assert.deepEqual(await memory.recallCrossConversationExamples({ companyId: 'tenant-a', sessionId: 'whatsapp-a' }), []);
  assert.equal(calls.length, 0);

  await memory.recallCrossConversationExamples({
    companyId: 'tenant-a', agentKey: 'agent-a', sessionId: 'whatsapp-a', message: 'prazo de entrega',
  });

  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /company_id = \$1/);
  assert.match(calls[0].sql, /metadata->>'agentKey' = \$2/);
  assert.match(calls[0].sql, /metadata->>'sessionId' = \$3/);
  assert.match(calls[0].sql, /feedback_rating = 'positive'/);
  assert.match(calls[0].sql, /feedback_rating = 'corrected'/);
  assert.doesNotMatch(calls[0].sql, /strategy_applied = 'human_operator_golden_sample'/);
  assert.deepEqual(calls[0].params.slice(0, 3), ['tenant-a', 'agent-a', 'whatsapp-a']);
});

test('learning prompt does not claim unmeasured attendance history', () => {
  const memory = new CrossConversationMemory({ query: async () => ({ rows: [] }) });
  const prompt = memory.compileCrossConversationPrompt([]);

  assert.doesNotMatch(prompt, /milhares de atendimentos/i);
  assert.match(prompt, /evidências validadas/i);
});
