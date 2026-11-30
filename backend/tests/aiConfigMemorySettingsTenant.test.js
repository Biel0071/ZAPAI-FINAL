const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const settingsRepository = require('../src/data/repositories/systemSettingsRepository');
const aiConfigService = require('../services/aiConfigService');
const aiConfigRouter = require('../src/api/routes/aiConfig');

test('legacy memory preferences migrate once and subsequent updates remain tenant-scoped', async () => {
  const original = {
    getSetting: settingsRepository.getSetting,
    setSetting: settingsRepository.setSetting,
  };
  const rows = new Map([
    ['ai_config', JSON.stringify({ memorySettings: { enabled: false, rememberLastOrder: true, rememberPreferences: false } })],
  ]);
  settingsRepository.getSetting = async (key) => rows.has(key) ? { key, value: rows.get(key) } : null;
  settingsRepository.setSetting = async (key, value) => {
    rows.set(key, value);
    return { key, value };
  };

  try {
    const tenantAInitial = await aiConfigService.getTenantMemorySettings('tenant-a');
    const tenantBInitial = await aiConfigService.getTenantMemorySettings('tenant-b');
    assert.deepEqual(tenantAInitial, { enabled: false, rememberLastOrder: true, rememberPreferences: false });
    assert.deepEqual(tenantBInitial, tenantAInitial);

    const updated = await aiConfigService.saveTenantMemorySettings('tenant-a', {
      enabled: true,
      rememberLastOrder: false,
      rememberPreferences: true,
      companyId: 'tenant-b',
      unexpected: 'must not persist',
    });

    assert.deepEqual(updated, { enabled: true, rememberLastOrder: false, rememberPreferences: true });
    assert.deepEqual(await aiConfigService.getTenantMemorySettings('tenant-b'), tenantBInitial);
    assert.equal(rows.has('ai_memory_settings:tenant-a'), true);
    assert.equal(rows.has('ai_memory_settings:tenant-b'), true);
  } finally {
    Object.assign(settingsRepository, original);
  }
});

test('tenant memory settings reject an empty company scope', async () => {
  await assert.rejects(() => aiConfigService.getTenantMemorySettings(''), /company/i);
  await assert.rejects(() => aiConfigService.saveTenantMemorySettings(null, {}), /company/i);
});

test('ordinary tenant users may read runtime preferences but cannot change or inspect memory data', async () => {
  const original = {
    getTenantMemorySettings: aiConfigService.getTenantMemorySettings,
    saveTenantMemorySettings: aiConfigService.saveTenantMemorySettings,
  };
  const seen = [];
  aiConfigService.getTenantMemorySettings = async (companyId) => {
    seen.push(['get', companyId]);
    return { enabled: true, rememberLastOrder: true, rememberPreferences: true };
  };
  aiConfigService.saveTenantMemorySettings = async (...args) => { seen.push(['save', ...args]); return {}; };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = { role: 'user' };
    req.authTenantId = 'tenant-a';
    next();
  });
  app.use('/', aiConfigRouter);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}/ai/memory`;
    const read = await fetch(base);
    assert.equal(read.status, 200);
    assert.equal((await read.json()).enabled, true);
    const write = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(write.status, 403);
    const inspect = await fetch(`${base}/search?q=private`);
    assert.equal(inspect.status, 403);
    assert.deepEqual(seen, [['get', 'tenant-a']]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    Object.assign(aiConfigService, original);
  }
});
