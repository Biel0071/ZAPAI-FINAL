const test = require('node:test');
const assert = require('node:assert/strict');
const { runHumanAttendanceLearningCycle, getEligibleCompanies } = require('../src/infrastructure/workers/humanAttendanceWorker');
const { closeDatabase } = require('../src/infrastructure/config/database');

test.after(async () => closeDatabase());

test('human attendance worker scans each distinct database tenant without inventing default', async () => {
  const scanned = [];
  const result = await runHumanAttendanceLearningCycle({
    queryFn: async (sql) => {
      assert.match(sql, /FROM conversations/);
      assert.match(sql, /company_id IS NOT NULL/);
      return { rows: [{ company_id: ' tenant-a ' }, { company_id: 'tenant-a' }, { company_id: 'tenant-b' }, { company_id: '' }] };
    },
    learner: {
      async mineAndEvolveFromManualAttendance({ companyId }) {
        scanned.push(companyId);
        return { ok: true, newSamplesLearned: companyId === 'tenant-a' ? 2 : 0 };
      },
    },
    logger: { log() {}, warn() {}, error() {} },
  });

  assert.deepEqual(scanned, ['tenant-a', 'tenant-b']);
  assert.equal(result.ok, true);
  assert.equal(result.companies, 2);
  assert.equal(result.newSamplesLearned, 2);
});

test('human attendance worker does not run without an explicit company id', async () => {
  let calls = 0;
  const result = await runHumanAttendanceLearningCycle({
    queryFn: async () => ({ rows: [] }),
    learner: { async mineAndEvolveFromManualAttendance() { calls += 1; return { ok: true }; } },
    logger: { log() {}, warn() {}, error() {} },
  });
  assert.equal(result.skipped, 'no_companies');
  assert.equal(calls, 0);
});

test('company id scan trims blanks and removes duplicates', () => {
  assert.deepEqual(getEligibleCompanies([
    { company_id: ' tenant-a ' },
    { company_id: 'tenant-a' },
    { company_id: null },
    { company_id: '   ' },
  ]), ['tenant-a']);
});
