const test = require('node:test');
const assert = require('node:assert/strict');
const { createAiTestSessionService } = require('../services/aiTestSessionService');

test('AI test sessions are isolated by tenant, agent and WhatsApp session', async () => {
  const calls = [];
  const service = createAiTestSessionService(async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [{ id: 'a1b2c3d4-e5f6-4789-8abc-def012345678', company_id: 'tenant-a', agent_key: 'camila' }] };
  });

  await service.createSession({ companyId: 'tenant-a', agentKey: 'camila', sessionId: 'whatsapp-1', title: 'Quero cimento' });
  await service.listSessions({ companyId: 'tenant-a', agentKey: 'camila', sessionId: 'whatsapp-1' });
  await service.loadSession({ companyId: 'tenant-b', sessionId: 'a1b2c3d4-e5f6-4789-8abc-def012345678' });

  assert.match(calls[0].sql, /company_id, agent_key, session_id/);
  assert.deepEqual(calls[0].params.slice(1), ['tenant-a', 'camila', 'whatsapp-1', 'Quero cimento', '']);
  assert.match(calls[1].sql, /s\.company_id = \$1 AND s\.agent_key = \$2/);
  assert.deepEqual(calls[1].params, ['tenant-a', 'camila', 'whatsapp-1', 50]);
  assert.match(calls[2].sql, /company_id = \$2/);
  assert.deepEqual(calls[2].params, ['a1b2c3d4-e5f6-4789-8abc-def012345678', 'tenant-b']);
  assert.deepEqual(calls[3].params, ['a1b2c3d4-e5f6-4789-8abc-def012345678', 'tenant-b', 500]);
});

test('append messages accepts only bounded user and assistant test content', async () => {
  const calls = [];
  const service = createAiTestSessionService(async (sql, params) => {
    calls.push({ sql, params });
    return { rowCount: 2, rows: [{ id: 'a1b2c3d4-e5f6-4789-8abc-def012345678' }] };
  });
  const messages = [
    { role: 'user', text: 'Quero 20 cimentos', timestamp: '10:00' },
    { role: 'assistant', text: 'Prefere entrega ou retirada?', timestamp: '10:00', metadata: { tokens: 42, responseTimeMs: 1200 } },
  ];

  await service.appendMessages({ companyId: 'tenant-a', sessionId: 'a1b2c3d4-e5f6-4789-8abc-def012345678', messages });

  assert.match(calls[0].sql, /jsonb_to_recordset/);
  assert.match(calls[0].sql, /company_id = \$2/);
  assert.equal(JSON.parse(calls[0].params[2]).length, 2);
  await assert.rejects(() => service.appendMessages({ companyId: 'tenant-a', sessionId: 'a1b2c3d4-e5f6-4789-8abc-def012345678', messages: [{ role: 'system', text: 'inject' }] }), /inválid/i);
  await assert.rejects(() => service.appendMessages({ companyId: 'tenant-a', sessionId: 'a1b2c3d4-e5f6-4789-8abc-def012345678', messages: [{ role: 'user', text: 'x'.repeat(12001) }] }), /limite/i);
});
