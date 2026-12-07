const test = require('node:test');
const assert = require('node:assert/strict');
const { LearningEngine } = require('../src/ai/evolutionary/learningEngine');

test('correction mining counts distinct conversations and never activates a playbook', async () => {
  const calls = [];
  const fakePool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM ai_experience_events') && sql.includes('funnel_outcome')) return { rows: [] };
      if (sql.includes('FROM ai_experience_events')) {
        assert.match(sql, /COUNT\(DISTINCT conversation_id\)/);
        return { rows: [{
          customer_utterance: 'Como funciona o frete?',
          human_correction_text: 'Informe o CEP para confirmar o prazo.',
          feedback_category: 'strategy',
          agent_key: 'agent-a',
          session_id: 'whatsapp-a',
          freq: 2,
          conversation_ids: ['chat-a', 'chat-b'],
        }] };
      }
      if (sql.includes('SELECT id, status, observed_frequency')) return { rows: [] };
      if (sql.includes('INSERT INTO ai_learning_suggestions')) return { rows: [{ id: 9 }] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const engine = new LearningEngine(fakePool);
  const result = await engine.minePatterns({ companyId: 'tenant-a', autoPromote: true });

  assert.deepEqual(result, { ok: true, processed: 1 });
  const insert = calls.find(({ sql }) => sql.includes('INSERT INTO ai_learning_suggestions'));
  assert.equal(insert.params[1], 'agent-a');
  assert.equal(insert.params[2], 'whatsapp-a');
  assert.equal(insert.params[6], 2);
  assert.equal(insert.params[7], 'pending_approval');
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO ai_playbooks')), false);
});

test('an unscoped correction does not become a company-wide proposal', async () => {
  const calls = [];
  const engine = new LearningEngine({
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM ai_experience_events') && sql.includes('funnel_outcome')) return { rows: [] };
      if (sql.includes('FROM ai_experience_events')) return { rows: [{
        customer_utterance: 'Pergunta', human_correction_text: 'Correção humana validada',
        agent_key: null, session_id: null, freq: 1, conversation_ids: ['chat-a'],
      }] };
      if (sql.includes('SELECT id, status, observed_frequency')) return { rows: [] };
      if (sql.includes('INSERT INTO ai_learning_suggestions')) return { rows: [{ id: 10 }] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  });
  await engine.minePatterns({ companyId: 'tenant-a' });
  const correctionQuery = calls.find(({ sql }) => sql.includes('FROM ai_experience_events') && !sql.includes('funnel_outcome'));
  assert.match(correctionQuery.sql, /metadata->>'agentKey'/);
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO ai_learning_suggestions')), false);
});

test('confirmed positive outcomes from three independent conversations create a company proposal for review', async () => {
  const calls = [];
  const engine = new LearningEngine({
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM ai_experience_events') && sql.includes('funnel_outcome')) {
        assert.match(sql, /COUNT\(DISTINCT conversation_id\)/);
        return { rows: [{
          intent_detected: 'delivery_question',
          strategy_applied: 'human_operator_golden_sample',
          validated_reply: 'Peça o CEP para confirmar prazo e frete.',
          freq: 3,
          conversation_ids: ['chat-a', 'chat-b', 'chat-c'],
          event_ids: [101, 202, 303],
        }] };
      }
      if (sql.includes('FROM ai_experience_events')) return { rows: [] };
      if (sql.includes('SELECT id, status, observed_frequency')) return { rows: [] };
      if (sql.includes('INSERT INTO ai_learning_suggestions')) return { rows: [{ id: 11 }] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  });

  const result = await engine.minePatterns({ companyId: 'tenant-a' });
  const insert = calls.find(({ sql }) => sql.includes('INSERT INTO ai_learning_suggestions'));

  assert.deepEqual(result, { ok: true, processed: 1 });
  assert.match(insert.sql, /\$1, NULL, NULL, 'validated_outcome'/);
  assert.equal(insert.params[0], 'tenant-a');
  assert.match(insert.params[1], /delivery_question/);
  assert.match(insert.params[2], /Peça o CEP/);
  assert.equal(insert.params[3], 3);
  assert.match(insert.sql, /'pending_approval'/);
  assert.match(insert.params[5], /validated_customer_outcome/);
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO ai_playbooks')), false);
});

test('approving the same scoped suggestion twice does not create duplicate memory', async () => {
  let stage = 'pending_approval';
  let status = 'pending';
  let memoryInserts = 0;
  const client = {
    async query(sql) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('SELECT * FROM ai_learning_suggestions')) {
        return { rows: [{
          id: 15,
          company_id: 'tenant-a',
          agent_key: 'agent-a',
          session_id: 'whatsapp-a',
          situation_summary: 'Responder com cordialidade',
          after_behavior: 'Use um tom cordial e objetivo.',
          stage,
          status,
        }] };
      }
      if (sql.includes('INSERT INTO agent_memory_nodes')) {
        memoryInserts += 1;
        return { rows: [{ id: 88 }] };
      }
      if (sql.includes('UPDATE ai_learning_suggestions')) {
        stage = 'applied';
        status = 'approved';
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const engine = new LearningEngine({ connect: async () => client });

  const first = await engine.approveSuggestion({ suggestionId: 15, companyId: 'tenant-a', approvedBy: 'admin-a' });
  const second = await engine.approveSuggestion({ suggestionId: 15, companyId: 'tenant-a', approvedBy: 'admin-a' });

  assert.equal(first.ok, true);
  assert.equal(first.memoryId, 88);
  assert.equal(second.ok, false);
  assert.match(second.error, /já foi aplicada/);
  assert.equal(memoryInserts, 1);
});

test('learning engine refuses implicit default company for reads and mutations', async () => {
  let calls = 0;
  const engine = new LearningEngine({
    async query() { calls += 1; return { rows: [] }; },
    async connect() { calls += 1; throw new Error('should not connect without a company'); },
  });
  const operations = [
    () => engine.minePatterns(),
    () => engine.getEvolutionMetrics(),
    () => engine.listSuggestions(),
    () => engine.approveSuggestion({ suggestionId: 1, approvedBy: 'admin-a' }),
    () => engine.testSuggestionSandbox({ suggestionId: 1 }),
    () => engine.rejectSuggestion({ suggestionId: 1 }),
  ];

  for (const operation of operations) {
    await assert.rejects(operation(), { code: 'COMPANY_CONTEXT_REQUIRED' });
  }
  assert.equal(calls, 0);
});
