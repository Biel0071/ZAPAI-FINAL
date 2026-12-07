const test = require('node:test');
const assert = require('node:assert/strict');
const experienceModule = require('../src/ai/evolutionary/experienceEngine');

test('manual interventions bind to the persisted conversation company and WhatsApp session', async () => {
  let call;
  const engine = new experienceModule.ExperienceEngine({
    query: async (sql, params) => {
      call = { sql, params };
      return { rows: [{ id: 19 }] };
    },
  });

  const result = await engine.registerHumanIntervention({
    conversationId: '431',
    companyId: 'tenant-a',
    sessionId: 'wa-a',
    humanText: 'Ajuste confirmado pelo operador.',
    reason: 'manual_phone_takeover',
  });

  assert.deepEqual(result, { ok: true, eventId: 19 });
  assert.match(call.sql, /metadata->>'sessionId' = \$5/);
  assert.match(call.sql, /company_id = \$2/);
  assert.match(call.sql, /WHERE id = \(\s*SELECT/);
  assert.deepEqual(call.params.slice(0, 5), ['431', 'tenant-a', 'Ajuste confirmado pelo operador.', 'manual_phone_takeover', 'wa-a']);
});

test('manual interventions without verified tenant/session scope do not write', async () => {
  let writes = 0;
  const engine = new experienceModule.ExperienceEngine({ query: async () => { writes += 1; return { rows: [] }; } });

  const result = await engine.registerHumanIntervention({
    conversationId: '431',
    companyId: 'tenant-a',
    humanText: 'Texto sem sessão validada.',
  });

  assert.deepEqual(result, { ok: false, skipped: 'missing_scope' });
  assert.equal(writes, 0);
});

test.after(async () => experienceModule.pool.end());
