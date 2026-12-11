const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../src/api/controllers/aiController'), 'utf8');

function fixture(autonomyLevel = 'confirm') {
  const audits = [];
  const runs = [];
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, console,
    require: name => name.endsWith('/auditLogRepository') ? { createAuditLog: async log => audits.push(log) }
      : name.endsWith('/infrastructure/config/database') ? { query: async () => ({ rows: [{ value: { autonomyLevel } }] }) }
      : name.endsWith('/devAssistant') ? { runAssistantCommand: async (command, options) => { runs.push({ command, options }); return { success: true }; } }
        : {},
  }, { filename: 'aiController.js' });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { controller: module.exports, res, audits, runs };
}

test('ZAI chat and commands require the exact master_admin role', async () => {
  const f = fixture();
  await f.controller.assistantChat({ auth: { role: 'admin' }, body: { question: 'status' } }, f.res);
  assert.equal(f.res.code, 403);
  await f.controller.assistantCommand({ auth: { role: 'master' }, body: { command: 'status' } }, f.res);
  assert.equal(f.res.code, 403);
  assert.equal(f.runs.length, 0);
});

test('suggest autonomy never executes mutations', async () => {
  const f = fixture('suggest');
  const req = { auth: { role: 'master_admin' }, body: { command: 'update store', confirmed: true, targetCompanyId: 'company-7' }, headers: {} };
  await f.controller.assistantCommand(req, f.res);
  assert.equal(f.res.code, 409);
  assert.equal(f.res.body.suggestionsOnly, true);
  assert.equal(f.runs.length, 0);
});

test('mutating commands require confirmation and an explicit target company, then record the master action', async () => {
  const f = fixture();
  const req = { auth: { role: 'master_admin', username: 'root', sub: 'master-1' }, authTenantId: 'platform', body: { command: 'publish campaign' }, headers: {} };
  await f.controller.assistantCommand(req, f.res);
  assert.equal(f.res.code, 409);
  assert.equal(f.runs.length, 0);

  req.body.confirmed = true;
  await f.controller.assistantCommand(req, f.res);
  assert.equal(f.res.code, 400);
  assert.equal(f.runs.length, 0);

  req.body.targetCompanyId = 'company-7';
  await f.controller.assistantCommand(req, f.res);
  assert.equal(f.res.code, 200);
  assert.equal(f.runs[0].options.targetCompanyId, 'company-7');
  assert.equal(f.runs[0].options.userId, 'master-1');
  assert.equal(f.audits[0].targetId, 'company-7');
  assert.equal(f.audits[0].action, 'zai_assistant_command_mutation');
});
