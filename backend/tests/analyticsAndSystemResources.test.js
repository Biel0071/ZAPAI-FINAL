const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const path = require('node:path');

test('GET /api/system/resources returns real CPU cores and memory without ReferenceError', async () => {
  const systemRouterPath = path.resolve(__dirname, '../src/api/routes/system.js');
  const dbPath = path.resolve(__dirname, '../src/infrastructure/config/database.js');
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { query: async () => ({ rows: [] }), pool: { query: async () => ({ rows: [] }) } },
  };
  delete require.cache[systemRouterPath];
  const systemRouter = require(systemRouterPath);

  const app = express();
  app.use('/api/system', systemRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/system/resources`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.ok(body.data.cpu.cores >= 1);
    assert.ok(body.data.memory.totalMb > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('analyticsController.getMetrics range branch includes openConversations and inboxQueue', async () => {
  const controllerPath = path.resolve(__dirname, '../src/api/controllers/analyticsController.js');
  const dbPath = path.resolve(__dirname, '../src/infrastructure/config/database.js');
  const queries = [];
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: [] }),
      pool: {
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM sessions')) return { rows: [{ sessions: 1 }] };
          if (sql.includes('FROM messages')) return { rows: [{ messages: 12, ai_responses: 8, active_chats: 4 }] };
          if (sql.includes('open_conversations')) return { rows: [{ open_conversations: 373 }] };
          if (sql.includes('FROM conversations')) return { rows: [{ conversations: 154, leads: 150 }] };
          if (sql.includes('agent_memory_nodes')) return { rows: [{ count: 42 }] };
          return { rows: [] };
        },
      },
    },
  };
  delete require.cache[controllerPath];
  const controller = require(controllerPath);

  const req = {
    authTenantId: 'default',
    query: {
      start: new Date(Date.now() - 86_400_000).toISOString(),
      end: new Date().toISOString(),
    },
    app: { locals: { store: {} } },
  };
  let statusCode = 200;
  let body = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };

  await controller.getMetrics(req, res);
  assert.equal(statusCode, 200);
  assert.equal(body.openConversations, 373);
  assert.equal(body.inboxQueue, 373);
  assert.equal(body.totalConversations, 154);
  assert.equal(body.messagesToday, 12);
  assert.ok(queries.some((q) => q.sql.includes('last_message_at')));
});
