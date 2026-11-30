const test = require('node:test');
const assert = require('node:assert/strict');
const { HumanAttendanceLearner } = require('../src/ai/evolutionary/humanAttendanceLearner');
test.after(async () => require('../src/ai/evolutionary/humanAttendanceLearner').pool.end());

test('learning metrics preserve tenant-scoped zero and leave unmeasured quality unavailable', async () => {
  const calls = [];
  const engine = new HumanAttendanceLearner({ query: async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [{ total: '0', total_exp: '0', human_samples: '0', positive_exp: '0', negative_exp: '0' }] };
  } });
  const result = await engine.calculateAgentLevel({ companyId: 'tenant-empty' });
  assert.equal(result.totalHumanMessages, 0);
  assert.equal(result.totalXp, 0);
  assert.equal(result.evolutionScore, 0);
  assert.equal(result.objectionsLearned, 0);
  assert.equal(result.naturalnessScore, null);
  assert.equal(result.successRate, null);
  assert.equal(result.conversionsCount, null);
  assert.ok(calls.every(call => call.params[0] === 'tenant-empty'));
});

test('learning metrics and patterns reject missing company context before database access', async () => {
  let queryCount = 0;
  const engine = new HumanAttendanceLearner({ query: async () => {
    queryCount += 1;
    return { rows: [] };
  } });

  await assert.rejects(engine.calculateAgentLevel({}), /Empresa obrigatória/);
  await assert.rejects(engine.getLearnedPatterns({}), /Empresa obrigatória/);
  assert.equal(queryCount, 0);
});

test('learning metrics scope conversation XP and conversions to the requested attendant', async () => {
  const calls = [];
  const engine = new HumanAttendanceLearner({ query: async (sql, params) => {
    calls.push({ sql, params });
    if (/conversation_evolution_scores/.test(sql)) {
      return { rows: [{ real_conv_xp: params[1] === 'joao_silva' ? 120 : 900, scored_count: params[1] === 'joao_silva' ? 2 : 9 }] };
    }
    if (/FROM conversations/.test(sql)) return { rows: [{ total: params[1] === 'joao_silva' ? '1' : '6' }] };
    return { rows: [{ total: '10', total_exp: '4', human_samples: '4', positive_exp: '2', negative_exp: '2' }] };
  } });
  const joao = await engine.calculateAgentLevel({ companyId: 'tenant-a', agentKey: 'joao_silva', force: true });
  const camila = await engine.calculateAgentLevel({ companyId: 'tenant-a', agentKey: 'camila', force: true });
  assert.equal(joao.scoredConversationsCount, 2);
  assert.equal(camila.scoredConversationsCount, 9);
  assert.equal(joao.conversionsCount, 1);
  assert.equal(camila.conversionsCount, 6);
  assert.notEqual(joao.totalXp, camila.totalXp);
  assert.equal(joao.successRate, 50);
  assert.equal(joao.naturalnessScore, null);
  assert.equal(joao.metricScope.conversations, 'attendant');
  assert.equal(joao.metricScope.learning, 'store');
  const scoped = calls.filter(call => /conversation_evolution_scores|FROM conversations/.test(call.sql));
  assert.ok(scoped.every(call => call.params[0] === 'tenant-a' && ['joao_silva', 'camila'].includes(call.params[1])));
});

test('learning metrics propagate query failure without fabricated progress', async () => {
  const engine = new HumanAttendanceLearner({ query: async () => { throw new Error('offline'); } });
  await assert.rejects(engine.calculateAgentLevel({ companyId: 'tenant-error' }), /offline/);
});

test('learned examples do not claim measured naturalness', async () => {
  const engine = new HumanAttendanceLearner({ query: async () => ({ rows: [{ id: 1, intent_detected: 'general', ai_reply: 'Actual reply' }] }) });
  const [pattern] = await engine.getLearnedPatterns({ companyId: 'tenant-a' });
  assert.equal(pattern.naturalnessRating, null);
});

test('learned examples distinguish query failure from an empty collection', async () => {
  const engine = new HumanAttendanceLearner({ query: async () => { throw new Error('offline'); } });
  await assert.rejects(engine.getLearnedPatterns({ companyId: 'tenant-error' }), /offline/);
});

test('manual learning reads only conversations from the requesting company', async () => {
  const calls = [];
  const engine = new HumanAttendanceLearner({ query: async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [] };
  } });
  await engine.mineAndEvolveFromManualAttendance({ companyId: 'tenant-a', limit: 20 });
  assert.match(calls[0].sql, /c\.company_id = \$2/);
  assert.deepEqual(calls[0].params, [20, 'tenant-a']);
});

test('manual learning refuses to fall back to a global company', async () => {
  let queried = false;
  const engine = new HumanAttendanceLearner({ query: async () => { queried = true; return { rows: [] }; } });
  const result = await engine.mineAndEvolveFromManualAttendance({ companyId: '' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Empresa obrigatória/);
  assert.equal(queried, false);
});

test('manual attendance references are stored without asserting a positive outcome', async () => {
  let insertedEvent;
  let miningQuery = '';
  let legacyStatsWrites = 0;
  const engine = new HumanAttendanceLearner({ query: async (sql, params) => {
    if (/FROM messages cl/.test(sql)) {
      miningQuery = sql;
      return { rows: [{
        conversation_id: 'conversation-a',
        session_id: 'whatsapp-a',
        agent_key: 'camila',
        customer_msg_id: 'customer-msg-a',
        agent_msg_id: 'agent-msg-a',
        lead_id: 12,
        customer_msg: 'Qual o prazo de entrega?',
        agent_reply: 'Me informe o CEP para eu confirmar o prazo.',
        agent_time: new Date('2026-11-20T10:00:00Z'),
      }] };
    }
    if (/SELECT id FROM ai_experience_events/.test(sql)) return { rows: [] };
    if (/INSERT INTO ai_evolution_stats/.test(sql)) legacyStatsWrites++;
    if (/INSERT INTO ai_experience_events/.test(sql)) {
      insertedEvent = { sql, params };
      return { rows: [{ id: 1 }] };
    }
    if (/COUNT\(\*\) AS total FROM messages/.test(sql)) return { rows: [{ total: '0' }] };
    if (/total_exp/.test(sql)) return { rows: [{ total_exp: '1', human_samples: '1', positive_exp: '0', negative_exp: '0' }] };
    if (/FROM ai_playbooks/.test(sql)) return { rows: [{ total: '0' }] };
    if (/FROM conversation_evolution_scores/.test(sql)) return { rows: [{ real_conv_xp: '0', scored_count: '0' }] };
    if (/FROM conversations/.test(sql)) return { rows: [{ total: '0' }] };
    return { rows: [] };
  } });

  const result = await engine.mineAndEvolveFromManualAttendance({ companyId: 'tenant-a', limit: 20 });

  assert.equal(result.newSamplesLearned, 1);
  assert.match(miningQuery, /connection_attendant_assignments/);
  assert.match(miningQuery, /digital_attendants/);
  assert.match(miningQuery, /NOT EXISTS\s*\(\s*SELECT 1\s+FROM ai_experience_events prior/s);
  assert.ok(miningQuery.includes("]+\\.[[:alpha:]]{2,}"));
  assert.ok(miningQuery.includes("'\\m[0-9]{3}"));
  assert.match(insertedEvent.sql, /'human_operator_reference'/);
  assert.match(insertedEvent.sql, /FALSE, FALSE, NULL/);
  assert.match(insertedEvent.sql, /NULL, \$8, \$9/);
  assert.equal(insertedEvent.params[2], 'tenant-a');
  assert.match(insertedEvent.params[7], /"provenance":"manual_attendance"/);
  assert.match(insertedEvent.params[7], /"agentKey":"camila"/);
  assert.match(insertedEvent.params[7], /"customerMessageId":"customer-msg-a"/);
  assert.match(insertedEvent.params[7], /"agentMessageId":"agent-msg-a"/);
  assert.match(insertedEvent.params[7], /"sessionId":"whatsapp-a"/);
  assert.equal(legacyStatsWrites, 0);
});
