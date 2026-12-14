const test = require('node:test');
const assert = require('node:assert/strict');

function stubModule(relativePath, exports) {
  const id = require.resolve(relativePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const queries = [];
stubModule('../src/infrastructure/config/database', {
  query: async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes('FROM conversations conv') && sql.includes('LIMIT 1')) {
      return { rows: [{ id: 101, lead_id: 22, remote_jid: '5511999990001@s.whatsapp.net', session_id: 'main', phone: '5511999990001' }] };
    }
    return { rows: [] };
  },
});
stubModule('../src/data/repositories/contactRepository', {});
stubModule('../services/messageEmoji', { extractEmojis: () => [] });
stubModule('../services/whatsapp/shared/identifiers', {
  getPhoneAliases: (phone) => [String(phone || '').replace(/\D/g, '')].filter(Boolean),
});

const conversationRepository = require('../src/data/repositories/conversationRepository');
const messageRepository = require('../src/data/repositories/messageRepository');

test.beforeEach(() => queries.splice(0));

test('conversationRepository supports active, unread, ai, and archived filters with tenant isolation and multi-page offset', async () => {
  await conversationRepository.listConversations('tenant-1', 40, { offset: 0, sessionId: 'main', filter: 'active', useCache: false });
  await conversationRepository.listConversations('tenant-1', 40, { offset: 40, sessionId: 'main', filter: 'unread', useCache: false });
  await conversationRepository.listConversations('tenant-1', 40, { offset: 80, sessionId: 'main', filter: 'ai', useCache: false });
  await conversationRepository.listConversations('tenant-1', 40, { offset: 120, sessionId: 'main', filter: 'archived', useCache: false });

  assert.equal(queries.length, 4);

  for (const q of queries) {
    assert.match(q.sql, /conv\.company_id = \$1/);
    assert.equal(q.params[0], 'tenant-1');
  }

  assert.match(queries[0].sql, /COALESCE\(conv\.archived, false\) = false AND \(conv\.status IS NULL OR conv\.status != 'archived'\)/);
  assert.equal(queries[0].params.at(-2), 40);
  assert.equal(queries[0].params.at(-1), 0);

  assert.match(queries[1].sql, /conv\.unread_count > 0/);
  assert.equal(queries[1].params.at(-2), 40);
  assert.equal(queries[1].params.at(-1), 40);

  assert.match(queries[2].sql, /conv\.ai_enabled = true/);
  assert.match(queries[2].sql, /COALESCE\(conv\.archived, false\) = false/);
  assert.equal(queries[2].params.at(-2), 40);
  assert.equal(queries[2].params.at(-1), 80);

  assert.match(queries[3].sql, /conv\.archived = true OR conv\.status = 'archived'/);
  assert.equal(queries[3].params.at(-2), 40);
  assert.equal(queries[3].params.at(-1), 120);
});

test('messageRepository uses COALESCE(m.timestamp, m.created_at) for before + beforeId pagination so null-timestamp rows are not skipped', async () => {
  const beforeIso = '2026-10-15T12:30:00.000Z';
  await messageRepository.getMessagesByConversation('101', {
    companyId: 'tenant-1',
    limit: 40,
    before: beforeIso,
    beforeId: '500',
  });

  const msgQuery = queries.find((q) => q.sql.includes('FROM messages m'));
  assert.ok(msgQuery, 'Expected messages query to execute');
  assert.match(msgQuery.sql, /COALESCE\(m\.timestamp, m\.created_at\), m\.id\) < \(\$\d+, \$\d+::integer\)/);
  assert.match(msgQuery.sql, /m\.company_id = \$1/);
  assert.equal(msgQuery.params[0], 'tenant-1');
  assert.ok(msgQuery.params.some((v) => v instanceof Date && v.toISOString() === beforeIso));
  assert.ok(msgQuery.params.includes(500));
  assert.equal(msgQuery.params.at(-1), 40);
});

test('conversationsController passes filter, limit=40, and deep offsets through to ConversationService', async () => {
  const controllerPath = require.resolve('../src/api/controllers/conversationsController');
  const servicePath = require.resolve('../src/messaging/inbox/inbox/services/ConversationService');
  const originalController = require.cache[controllerPath];
  const originalService = require.cache[servicePath];

  const serviceCalls = [];
  require.cache[servicePath] = {
    id: servicePath,
    filename: servicePath,
    loaded: true,
    exports: {
      listConversations: async (args) => {
        serviceCalls.push({ kind: 'list', args });
        return [{ id: `conv-${args.offset}`, lastMessageAt: '2025-10-01T12:00:00Z' }];
      },
      getConversationMessages: async (args) => {
        serviceCalls.push({ kind: 'messages', args });
        return [{ id: 'msg-older', timestamp: '2025-10-01T11:59:00Z' }];
      },
    },
  };
  delete require.cache[controllerPath];
  const controller = require('../src/api/controllers/conversationsController');

  const invoke = async (handler, req) => {
    let statusCode = 200;
    let payload = null;
    const res = {
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; },
    };
    await handler(req, res);
    return { statusCode, payload };
  };

  try {
    for (const [idx, f] of ['active', 'unread', 'ai', 'archived'].entries()) {
      const offset = idx * 40 + 2000;
      const out = await invoke(controller.getConversations, {
        authTenantId: 'tenant-xyz',
        query: { limit: '40', offset: String(offset), sessionId: 'main', filter: f },
        app: { locals: { store: { databaseEnabled: true } } },
      });
      assert.equal(out.statusCode, 200);
      assert.equal(out.payload.length, 1);
    }

    assert.equal(serviceCalls.length, 4);
    assert.deepEqual(
      serviceCalls.map((c) => [c.args.companyId, c.args.filter, c.args.limit, c.args.offset, c.args.sessionId]),
      [
        ['tenant-xyz', 'active', 40, 2000, 'main'],
        ['tenant-xyz', 'unread', 40, 2040, 'main'],
        ['tenant-xyz', 'ai', 40, 2080, 'main'],
        ['tenant-xyz', 'archived', 40, 2120, 'main'],
      ],
    );

    const msgOut = await invoke(controller.getConversationMessages, {
      authTenantId: 'tenant-xyz',
      params: { conversationId: '17798' },
      query: { limit: '40', before: '2026-10-15T12:30:00.000Z', beforeId: '500' },
      app: { locals: { store: { databaseEnabled: true } } },
    });
    assert.equal(msgOut.statusCode, 200);
    assert.equal(msgOut.payload.length, 1);
    const msgCall = serviceCalls[4].args;
    assert.equal(msgCall.conversationId, '17798');
    assert.equal(msgCall.companyId, 'tenant-xyz');
    assert.equal(msgCall.limit, 40);
    assert.equal(msgCall.before, '2026-10-15T12:30:00.000Z');
    assert.equal(msgCall.beforeId, '500');
  } finally {
    if (originalService) require.cache[servicePath] = originalService;
    else delete require.cache[servicePath];
    if (originalController) require.cache[controllerPath] = originalController;
    else delete require.cache[controllerPath];
  }
});
