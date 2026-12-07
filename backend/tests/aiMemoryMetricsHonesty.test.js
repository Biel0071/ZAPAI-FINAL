const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../src/infrastructure/config/database');
const controller = require('../src/api/controllers/aiConfigController');
const aiMemoryEngine = require('../services/aiMemoryEngine');

function responseRecorder() {
  return {
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
}

test('memory analytics and search report database failures instead of successful empty data', async () => {
  const originalQuery = database.pool.query;
  database.pool.query = async () => { throw new Error('database unavailable'); };
  try {
    const analyticsRes = responseRecorder();
    await controller.getMemoryAnalytics({ authTenantId: 'tenant-a', query: {}, app: { locals: { store: {} } } }, analyticsRes);
    assert.equal(analyticsRes.statusCode, 503);
    assert.equal(analyticsRes.payload.success, false);
    assert.equal(analyticsRes.payload.data, undefined);

    const searchRes = responseRecorder();
    await controller.searchMemory({ authTenantId: 'tenant-a', query: { q: 'prazo' }, app: { locals: { store: {} } } }, searchRes);
    assert.equal(searchRes.statusCode, 503);
    assert.equal(searchRes.payload.success, false);
    assert.equal(searchRes.payload.data, undefined);
  } finally {
    database.pool.query = originalQuery;
  }
});

test('memory analytics counts persisted contacts and messages for the authenticated company and connection', async () => {
  const originalQuery = database.pool.query;
  const originalSearchPersisted = aiMemoryEngine.searchPersisted;
  const calls = [];
  database.pool.query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('COUNT(DISTINCT')) {
      return { rows: [{ total_contacts: 7, total_messages: 22, total_audio_requests: 1 }] };
    }
    if (sql.includes('FROM ai_conversation_memory')) {
      return { rows: [{ contact_id: 'contact-1', sentiment: 'positive', intent: 'delivery', metrics: { totalMessages: 3 } }] };
    }
    if (sql.includes('agent_memory_nodes')) return { rows: [{ count: 0 }] };
    if (sql.includes('agent_memory_edges')) return { rows: [{ count: 0 }] };
    throw new Error(`Unexpected query: ${sql}`);
  };
  aiMemoryEngine.searchPersisted = async () => [{ contact_id: 'contact-1', sentiment: 'positive', intent: 'delivery', metrics: { totalMessages: 3 } }];

  try {
    const res = responseRecorder();
    await controller.getMemoryAnalytics({ authTenantId: 'tenant-a', query: { sessionId: 'whatsapp-main' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.data.totalContacts, 7);
    assert.equal(res.payload.data.totalMessages, 22);
    const aggregate = calls.find(({ sql }) => sql.includes('COUNT(DISTINCT'));
    assert.deepEqual(aggregate.params, ['tenant-a', 'whatsapp-main']);
    assert.match(aggregate.sql, /company_id\s*=\s*\$1/);
    assert.match(aggregate.sql, /session_id\s*=\s*\$2/);
  } finally {
    database.pool.query = originalQuery;
    aiMemoryEngine.searchPersisted = originalSearchPersisted;
  }
});
