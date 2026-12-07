const test = require('node:test');
const assert = require('node:assert/strict');
const { ExperienceEngine } = require('../src/ai/evolutionary/experienceEngine');

test('experience events without company and conversation scope are not persisted', async () => {
  const calls = [];
  const engine = new ExperienceEngine({ query: async (...args) => { calls.push(args); return { rows: [{ id: 1 }] }; } });

  const missingCompany = await engine.recordExperienceEvent({ conversationId: 'conversation-1' });
  const missingConversation = await engine.recordExperienceEvent({ companyId: 'tenant-a' });

  assert.equal(missingCompany, null);
  assert.equal(missingConversation, null);
  assert.equal(calls.length, 0);
});

test('customer replies are engagement signals, not positive examples without scoped validation', async () => {
  const calls = [];
  const engine = new ExperienceEngine({ query: async (...args) => { calls.push(args); return { rows: [] }; } });

  const unscoped = await engine.findSimilarExperiences({ companyId: 'tenant-a', message: 'frete' });
  const scoped = await engine.findSimilarExperiences({
    companyId: 'tenant-a',
    agentKey: 'agent-a',
    sessionId: 'whatsapp-a',
    message: 'frete',
  });

  assert.deepEqual(unscoped, []);
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /metadata->>'agentKey'\s*=\s*\$2/);
  assert.match(calls[0][0], /metadata->>'sessionId'\s*=\s*\$3/);
  assert.match(calls[0][0], /feedback_rating\s*=\s*'positive'/);
  assert.match(calls[0][0], /feedback_rating\s*=\s*'corrected'/);
  assert.doesNotMatch(calls[0][0], /customer_replied\s*=\s*TRUE/);
  assert.deepEqual(calls[0][1].slice(0, 3), ['tenant-a', 'agent-a', 'whatsapp-a']);
});

test('customer reaction updates only an experience in the same company and WhatsApp session', async () => {
  const calls = [];
  const engine = new ExperienceEngine({ query: async (...args) => { calls.push(args); return { rows: [{ id: 1 }] }; } });

  const missingScope = await engine.registerCustomerReaction({ conversationId: 'conversation-1', companyId: 'tenant-a' });
  assert.deepEqual(missingScope, { ok: false, skipped: 'missing_scope' });
  assert.equal(calls.length, 0);

  const result = await engine.registerCustomerReaction({
    conversationId: 'conversation-1', companyId: 'tenant-a', sessionId: 'whatsapp-a', responseTimeSeconds: 12,
  });
  assert.equal(result.ok, true);
  assert.match(calls[0][0], /conversation_id\s*=\s*\$1 AND company_id\s*=\s*\$2/);
  assert.match(calls[0][0], /metadata->>'sessionId'\s*=\s*\$4/);
  assert.deepEqual(calls[0][1], ['conversation-1', 'tenant-a', 12, 'whatsapp-a']);
});
