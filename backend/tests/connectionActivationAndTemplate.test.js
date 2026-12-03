const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { after } = require('node:test');

const db = require('../src/infrastructure/config/database');
const aiToggle = require('../src/infrastructure/config/aiToggle');
const aiAgentService = require('../src/ai/agents/services/aiAgentService');
const systemSettingsRepository = require('../src/data/repositories/systemSettingsRepository');
const sessionsRouter = require('../src/api/routes/sessions');

after(async () => db.closeDatabase());

function createRouterApp(authState = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = authState.auth || { id: authState.userId || 10, role: authState.role || 'user', username: 'op' };
    if (authState.tenantId) req.authTenantId = authState.tenantId;
    next();
  });
  app.use('/api', sessionsRouter);
  return app;
}

async function withServer(app, run) {
  const server = await new Promise((resolve) => {
    const inst = app.listen(0, '127.0.0.1', () => resolve(inst));
  });
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('getAutomationPermission enforces per-WhatsApp ai_active without breaking fallback on missing assignment', async () => {
  const scopeDeps = {
    getAIEnabled: async () => true,
    getAutomationScope: async () => ({ mode: 'all' }),
  };

  // Global ON + session A paused -> blocked
  const paused = await aiToggle.getAutomationPermission(
    { companyId: 'tenant-1', sessionId: 'wa-b', phone: '5531999998888' },
    { ...scopeDeps, query: async () => ({ rows: [{ ai_active: false }] }) }
  );
  assert.deepEqual(paused, { allowed: false, reason: 'attendant_paused_on_session' });

  // Global ON + session B active -> allowed
  const active = await aiToggle.getAutomationPermission(
    { companyId: 'tenant-1', sessionId: 'wa-a', phone: '5531999998888' },
    { ...scopeDeps, query: async () => ({ rows: [{ ai_active: true }] }) }
  );
  assert.deepEqual(active, { allowed: true, reason: 'automation_scope_all' });

  // Global ON + no primary attendant row -> keep allowed
  const unassigned = await aiToggle.getAutomationPermission(
    { companyId: 'tenant-1', sessionId: 'wa-none', phone: '5531999998888' },
    { ...scopeDeps, query: async () => ({ rows: [] }) }
  );
  assert.deepEqual(unassigned, { allowed: true, reason: 'automation_scope_all' });

  // Global OFF -> nobody allowed even if session row is active
  const globalOff = await aiToggle.getAutomationPermission(
    { companyId: 'tenant-1', sessionId: 'wa-a', phone: '5531999998888' },
    { ...scopeDeps, getAIEnabled: async () => false, query: async () => ({ rows: [{ ai_active: true }] }) }
  );
  assert.deepEqual(globalOff, { allowed: false, reason: 'global_ai_off' });
});

test('setAgentActive(false) updates per-connection ai_active and never flips global ai_enabled or assigns random session', async () => {
  const originalConnect = db.pool.connect;
  const originalSetSetting = systemSettingsRepository.setSetting;
  const queries = [];
  const settingWrites = [];

  systemSettingsRepository.setSetting = async (key, val) => {
    settingWrites.push({ key, val });
  };

  const mockAgents = [
    { key: 'camila', name: 'Camila', active: true, status: 'active', sessionIds: [] },
  ];

  db.pool.connect = async () => ({
    async query(sql, params) {
      const s = String(sql);
      queries.push({ sql: s, params });
      if (s.includes('SELECT value FROM system_settings')) {
        return { rows: [{ value: JSON.stringify(mockAgents) }] };
      }
      if (s.includes('INSERT INTO digital_attendants')) {
        return { rows: [{ id: 'att_camila', key: 'camila', name: 'Camila', active: false }] };
      }
      if (s.includes('FROM digital_attendants')) {
        return { rows: [{ id: 'att_camila', key: 'camila', store_assignments: [], connection_assignments: [] }] };
      }
      if (s.includes('SELECT session_id FROM sessions')) {
        throw new Error('setAgentActive must NOT query sessions to auto-link random WhatsApp');
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const res = await aiAgentService.setAgentActive('camila', false, 'tenant-x');
    assert.equal(res.active, false);
    assert.deepEqual(res.sessionIds, []);
    assert.equal(settingWrites.length, 0, 'Pausing an agent must not write ai_enabled settings');
    assert.ok(queries.some((q) => q.sql.includes('UPDATE connection_attendant_assignments') && q.params[2] === false));
  } finally {
    db.pool.connect = originalConnect;
    systemSettingsRepository.setSetting = originalSetSetting;
  }
});

test('applyAgentTemplateToSession clones attendant, store, and products with new store_id without altering source', { timeout: 5000 }, async () => {
  const originalConnect = db.pool.connect;
  const originalPoolQuery = db.pool.query;
  const originalQuery = db.query;
  const originalGetSetting = systemSettingsRepository.getSetting;
  const originalSetSetting = systemSettingsRepository.setSetting;
  const inserted = { stores: [], products: [], profiles: [], assignments: [] };
  const initialAgents = [
    {
      key: 'camila',
      name: 'Camila',
      role: 'Vendas',
      personality: 'Prompt A',
      active: true,
      sessionIds: ['main'],
      storeId: 'store_vista_alegre',
    },
  ];
  let savedAgents = JSON.parse(JSON.stringify(initialAgents));

  systemSettingsRepository.getSetting = async () => null;
  systemSettingsRepository.setSetting = async () => null;
  db.query = async () => ({ rows: [] });
  db.pool.query = async () => ({ rows: [] });
  db.pool.connect = async () => ({
    async query(sql, params) {
      const s = String(sql);
      if (s.includes('SELECT value FROM system_settings')) {
        return { rows: [{ value: JSON.stringify(savedAgents) }] };
      }
      if (s.includes('INSERT INTO system_settings')) {
        savedAgents = JSON.parse(params[1]);
        return { rows: [] };
      }
      if (s.includes('SELECT session_id FROM sessions') && !s.includes('session_name')) {
        return { rows: [{ session_id: params[1] }] };
      }
      if (s.includes('SELECT session_name FROM sessions')) {
        return { rows: [{ session_name: 'Loja Centro' }] };
      }
      if (s.includes('SELECT store_id FROM session_ai_profiles')) {
        if (params[1] === 'main') return { rows: [{ store_id: 'store_vista_alegre' }] };
        return { rows: [] };
      }
      if (s.includes('SELECT * FROM ai_stores WHERE company_id')) {
        return { rows: [{ id: 'store_vista_alegre', name: 'Depósito Vista Alegre', segment: 'Construção', policies: 'PIX', knowledge: 'K' }] };
      }
      if (s.includes('INSERT INTO ai_stores')) {
        inserted.stores.push({ id: params[1], name: params[2] });
        return { rows: [] };
      }
      if (s.includes('SELECT * FROM products WHERE company_id')) {
        return { rows: [{ id: 'prod_1', company_id: 'default', store_id: 'store_vista_alegre', name: 'Cimento', price: 21.9 }] };
      }
      if (s.includes('INSERT INTO products')) {
        inserted.products.push({ id: params[0], store_id: params[2], name: params[3] });
        return { rows: [] };
      }
      if (s.includes('SELECT 1 FROM ai_stores') || s.includes('SELECT id FROM ai_stores')) return { rows: [{ id: params[1] }] };
      if (s.includes('SELECT 1 FROM sessions')) return { rows: [{ session_id: params[1] }] };
      if (s.includes('SELECT 1 FROM digital_attendants')) return { rows: [{ id: params[1] }] };
      if (s.includes('INSERT INTO digital_attendants')) return { rows: [{ id: params[0], key: params[2], name: params[3] }] };
      if (s.includes('FROM digital_attendants')) return { rows: [] };
      if (s.includes('INSERT INTO session_ai_profiles')) {
        inserted.profiles.push({ session_id: params[1], store_id: params[2] });
        return { rows: [] };
      }
      if (s.includes('INSERT INTO connection_attendant_assignments')) {
        inserted.assignments.push({ session_id: params[3], store_id: params[2] });
        return { rows: [] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const res = await aiAgentService.applyAgentTemplateToSession('default', 'camila', 'wa-2', { copyStore: true });
    assert.equal(res.success, true);
    assert.notEqual(res.agent.key, 'camila');
    assert.match(res.agent.name, /Camila.*Loja Centro/);
    assert.deepEqual(res.agent.sessionIds, ['wa-2']);
    assert.equal(inserted.stores.length, 1);
    assert.equal(inserted.products.length, 1);
    assert.equal(inserted.products[0].store_id, inserted.stores[0].id);
    assert.equal(inserted.profiles[0].store_id, inserted.stores[0].id);
    // Original agent remains untouched
    const original = savedAgents.find((a) => a.key === 'camila');
    assert.equal(original.storeId, 'store_vista_alegre');
    assert.deepEqual(original.sessionIds, ['main']);
  } finally {
    db.pool.connect = originalConnect;
    db.pool.query = originalPoolQuery;
    db.query = originalQuery;
    systemSettingsRepository.getSetting = originalGetSetting;
    systemSettingsRepository.setSetting = originalSetSetting;
  }
});

test('connections routes enforce role & ownership and isolate tenants cleanly', { timeout: 5000 }, async () => {
  const originalQuery = db.query;
  const originalSetConnActive = aiAgentService.setAgentConnectionActive;
  const seenSql = [];

  db.query = async (sql, params) => {
    const s = String(sql);
    seenSql.push({ sql: s, params });
    if (s.includes('FROM sessions s')) {
      return {
        rows: [
          {
            session_id: 'wa-owned',
            session_name: 'Loja Owned',
            phone_number: '5531999990001',
            status: 'connected',
            owner_user_id: 10,
            owner_username: 'op',
            store_id: 'st-1',
            store_name: 'Loja Owned',
            attendant_key: 'camila',
            attendant_name: 'Camila',
            assignment_ai_active: true,
          },
        ],
      };
    }
    if (s.includes('SELECT owner_user_id FROM sessions')) {
      if (params[1] === 'wa-owned') return { rows: [{ owner_user_id: 10 }] };
      return { rows: [{ owner_user_id: 99 }] };
    }
    return { rows: [] };
  };
  aiAgentService.setAgentConnectionActive = async (companyId, sessionId, active) => ({
    success: true,
    companyId,
    sessionId,
    active,
  });

  try {
    // Ordinary user (id 10): overview filters by owner_user_id=10 & tenant
    await withServer(createRouterApp({ role: 'user', userId: 10, tenantId: 'tenant-a' }), async (base) => {
      const ov = await fetch(`${base}/api/connections/overview`);
      assert.equal(ov.status, 200);
      assert.equal(seenSql[0].params[0], 'tenant-a');
      assert.equal(seenSql[0].params[1], 10);

      // Admin-only routes return 403 for user
      assert.equal((await fetch(`${base}/api/connections/wa-owned/store`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ storeId: 'st-1' }) })).status, 403);
      assert.equal((await fetch(`${base}/api/connections/wa-owned/apply-template`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sourceAgentKey: 'camila' }) })).status, 403);
      assert.equal((await fetch(`${base}/api/connections/wa-owned/owner`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 10 }) })).status, 403);
      assert.equal((await fetch(`${base}/api/connections/wa-owned/attendant`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agentKey: 'camila' }) })).status, 403);

      // Non-owner toggle -> 403
      const nonOwnerToggle = await fetch(`${base}/api/connections/wa-other/ai-active`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: false }),
      });
      assert.equal(nonOwnerToggle.status, 403);

      // Owner toggle -> 200
      const ownerToggle = await fetch(`${base}/api/connections/wa-owned/ai-active`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: false }),
      });
      assert.equal(ownerToggle.status, 200);
      const body = await ownerToggle.json();
      assert.equal(body.active, false);
    });
  } finally {
    db.query = originalQuery;
    aiAgentService.setAgentConnectionActive = originalSetConnActive;
  }
});
