const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

function replaceModule(name, exports, originals) {
  const path = require.resolve(name);
  originals.set(path, require.cache[path]);
  require.cache[path] = { exports };
}

async function withServer(router, run) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = { role: req.headers['x-test-role'] || 'master_admin', username: 'master' };
    next();
  });
  app.use(router);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('only master admin may issue a one-time invite and database stores only its hash', async () => {
  const originals = new Map();
  const queries = [];
  replaceModule('../src/data/repositories/userRepository', {
    getUserById: async (id) => id === 12 ? { id, tenant_id: 'tenant-a', role: 'user' } : null,
  }, originals);
  replaceModule('../src/infrastructure/config/database', {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (/INSERT INTO admin_user_invites/.test(sql)) return { rows: [{ id: 3, expires_at: '2030-01-01T00:00:00Z' }] };
      return { rows: [] };
    },
  }, originals);
  const routePath = require.resolve('../src/api/routes/adminUsers');
  originals.set(routePath, require.cache[routePath]);
  delete require.cache[routePath];
  const router = require(routePath);
  try {
    await withServer(router, async (base) => {
      const denied = await fetch(`${base}/users/12/invite`, { method: 'POST', headers: { 'x-test-role': 'admin' } });
      assert.equal(denied.status, 403);
      const response = await fetch(`${base}/users/12/invite`, { method: 'POST' });
      const body = await response.json();
      assert.equal(response.status, 201);
      assert.equal(body.data.oneTime, true);
      const stored = queries.find((item) => /INSERT INTO admin_user_invites/.test(item.sql));
      assert.equal(stored.params[1], 'tenant-a');
      assert.equal(stored.params[2], crypto.createHash('sha256').update(body.data.token).digest('hex'));
      assert.notEqual(stored.params[2], body.data.token);
    });
  } finally {
    for (const [path, original] of originals) {
      if (original) require.cache[path] = original;
      else delete require.cache[path];
    }
  }
});

test('invite redemption accepts one scoped token and applies a strong password once', async () => {
  const originals = new Map();
  const queries = [];
  replaceModule('../src/infrastructure/config/database', {
    query: async (sql, params) => {
      queries.push({ sql, params });
      return { rows: params[0] === crypto.createHash('sha256').update('a'.repeat(48)).digest('hex') ? [{ id: 12, tenant_id: 'tenant-a' }] : [] };
    },
  }, originals);
  const routePath = require.resolve('../src/api/routes/auth');
  originals.set(routePath, require.cache[routePath]);
  delete require.cache[routePath];
  const router = require(routePath);
  try {
    await withServer(router, async (base) => {
      const invalid = await fetch(`${base}/auth/accept-invite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'invalid', password: 'strong-password-123' }) });
      assert.equal(invalid.status, 400);
      const accepted = await fetch(`${base}/auth/accept-invite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'a'.repeat(48), password: 'strong-password-123' }) });
      assert.equal(accepted.status, 200);
      assert.match(queries.at(-1).sql, /target\.tenant_id/i);
      assert.equal(queries.at(-1).params[0], crypto.createHash('sha256').update('a'.repeat(48)).digest('hex'));
    });
  } finally {
    for (const [path, original] of originals) {
      if (original) require.cache[path] = original;
      else delete require.cache[path];
    }
  }
});
