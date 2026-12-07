const test = require('node:test');
const assert = require('node:assert/strict');
const { getEvolutionCompanyIds } = require('../services/agentEvolutionCron');

test.after(async () => {
  const database = require('../src/infrastructure/config/database');
  const learningEngine = require('../src/ai/evolutionary/learningEngine');
  await Promise.allSettled([database.closeDatabase(), learningEngine.pool.end()]);
});

test('does not invent the default company when the conversation query is empty', () => {
  assert.deepEqual(getEvolutionCompanyIds([]), []);
});

test('uses only distinct, trimmed company ids returned by the database', () => {
  assert.deepEqual(
    getEvolutionCompanyIds([
      { company_id: ' tenant-a ' },
      { company_id: 'tenant-a' },
      { company_id: null },
      { company_id: '' },
      { company_id: 'tenant-b' },
    ]),
    ['tenant-a', 'tenant-b'],
  );
});
