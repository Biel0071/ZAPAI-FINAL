const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { after } = require('node:test');

const memoryService = require('../services/aiMemoryEvolutionService');
const router = require('../src/api/routes/aiIntelligence');
const { closeDatabase } = require('../src/infrastructure/config/database');

after(async () => closeDatabase());

function createApp(auth = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = auth.auth || { role: auth.role || 'user' };
    if (auth.tenantId) req.authTenantId = auth.tenantId;
    if (auth.companyContext) req.adminCompanyContext = auth.companyContext;
    next();
  });
  app.use('/', router);
  return app;
}

async function withServer(app, run) {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('memory-evolution data is admin-only, including raw conversation explainability', async () => {
  const original = {
    getOverview: memoryService.getOverview,
    explainConversation: memoryService.explainConversation,
  };
  let called = false;
  memoryService.getOverview = async () => { called = true; return {}; };
  memoryService.explainConversation = async () => { called = true; return {}; };

  try {
    await withServer(createApp({ role: 'user', tenantId: 'tenant-a' }), async (base) => {
      const overview = await fetch(`${base}/ai/memory-evolution/overview`);
      assert.equal(overview.status, 403);
      const explanation = await fetch(`${base}/ai/memory-evolution/conversations/private/explain`);
      assert.equal(explanation.status, 403);
      assert.equal(called, false);
    });
  } finally {
    Object.assign(memoryService, original);
  }
});

test('memory writes derive company and memory id from the authenticated context and route', async () => {
  const original = {
    createMemory: memoryService.createMemory,
    updateMemory: memoryService.updateMemory,
  };
  const received = [];
  memoryService.createMemory = async (input) => { received.push(['create', input]); return input; };
  memoryService.updateMemory = async (input) => { received.push(['update', input]); return input; };

  try {
    await withServer(createApp({ role: 'admin', tenantId: 'tenant-a' }), async (base) => {
      const create = await fetch(`${base}/ai/memory-evolution/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          companyId: 'tenant-b',
          origin: 'approved_evolution',
          sourceRole: 'system',
          idempotencyKey: 'proposal:1',
          title: 'Origem validada',
          content: 'Conteúdo da empresa A',
        }),
      });
      assert.equal(create.status, 201);

      const update = await fetch(`${base}/ai/memory-evolution/memories/path-id`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'body-id', companyId: 'tenant-b', title: 'Atualizado' }),
      });
      assert.equal(update.status, 200);
    });

    assert.equal(received[0][1].companyId, 'tenant-a');
    assert.equal(received[0][1].origin, undefined);
    assert.equal(received[0][1].sourceRole, undefined);
    assert.equal(received[0][1].idempotencyKey, undefined);
    assert.equal(received[1][1].companyId, 'tenant-a');
    assert.equal(received[1][1].id, 'path-id');
  } finally {
    Object.assign(memoryService, original);
  }
});

test('master must select an authorized company before using the tenant intelligence API', async () => {
  const original = memoryService.getOverview;
  let called = false;
  memoryService.getOverview = async () => { called = true; return {}; };
  try {
    await withServer(createApp({ role: 'master', tenantId: 'master-global' }), async (base) => {
      const response = await fetch(`${base}/ai/memory-evolution/overview`);
      assert.equal(response.status, 403);
      assert.equal(called, false);
    });
  } finally {
    memoryService.getOverview = original;
  }
});

test('legacy global intelligence endpoints are retired without exposing shared process data', async () => {
  await withServer(createApp({ role: 'admin', tenantId: 'tenant-a' }), async (base) => {
    const response = await fetch(`${base}/ai/intelligence/panel`);
    assert.equal(response.status, 410);
    const payload = await response.json();
    assert.equal(payload.success, false);
  });
});
