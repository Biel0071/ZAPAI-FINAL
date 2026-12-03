const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const settingsRepository = require('../src/data/repositories/systemSettingsRepository');
const aiConfigService = require('../services/aiConfigService');
const aiConfigRouter = require('../src/api/routes/aiConfig');

test('business hours, absence message, and advanced AI settings are strictly isolated by company_id', async () => {
  const original = {
    getSetting: settingsRepository.getSetting,
    setSetting: settingsRepository.setSetting,
  };
  const rows = new Map([
    ['ai_config', JSON.stringify({
      businessHours: { open: '08:00', close: '18:00', timezone: 'America/Sao_Paulo', autoReplyOutsideHours: true, absenceMessage: 'Legado' },
      advancedAISettings: { temperature: 0.5, maxTokens: 500, responseDelaySeconds: 2, autoFollowUp: true },
    })],
  ]);
  settingsRepository.getSetting = async (key) => (rows.has(key) ? { key, value: rows.get(key) } : null);
  settingsRepository.setSetting = async (key, value) => {
    rows.set(key, value);
    return { key, value };
  };

  try {
    await aiConfigService.saveTenantBusinessHoursSettings('tenant-a', { openTime: '09:00', closeTime: '17:00', autoReplyOutsideHours: false });
    await aiConfigService.saveTenantAbsenceMessageSettings('tenant-a', { message: 'Empresa A fechada agora.' });
    await aiConfigService.saveTenantAdvancedAISettings('tenant-a', { temperature: 0.25, maxTokens: 900 });

    const bhA = await aiConfigService.getTenantBusinessHoursSettings('tenant-a');
    const bhB = await aiConfigService.getTenantBusinessHoursSettings('tenant-b');
    const absA = await aiConfigService.getTenantAbsenceMessageSettings('tenant-a');
    const absB = await aiConfigService.getTenantAbsenceMessageSettings('tenant-b');
    const advA = await aiConfigService.getTenantAdvancedAISettings('tenant-a');
    const advB = await aiConfigService.getTenantAdvancedAISettings('tenant-b');

    assert.equal(bhA.openTime, '09:00');
    assert.equal(bhA.autoReplyOutsideHours, false);
    assert.equal(bhB.openTime, '08:00');
    assert.equal(absA.message, 'Empresa A fechada agora.');
    assert.equal(absB.message, 'Legado');
    assert.equal(advA.temperature, 0.25);
    assert.equal(advA.maxTokens, 900);
    assert.equal(advB.temperature, 0.5);
  } finally {
    Object.assign(settingsRepository, original);
  }
});

test('config mutation routes block ordinary tenant users with 403 and require authenticated tenant', async () => {
  const original = {
    saveTenantBusinessHoursSettings: aiConfigService.saveTenantBusinessHoursSettings,
    saveTenantAbsenceMessageSettings: aiConfigService.saveTenantAbsenceMessageSettings,
    saveTenantAdvancedAISettings: aiConfigService.saveTenantAdvancedAISettings,
    getTenantBusinessHoursSettings: aiConfigService.getTenantBusinessHoursSettings,
  };
  let mutated = false;
  aiConfigService.saveTenantBusinessHoursSettings = async () => { mutated = true; return {}; };
  aiConfigService.saveTenantAbsenceMessageSettings = async () => { mutated = true; return {}; };
  aiConfigService.saveTenantAdvancedAISettings = async () => { mutated = true; return {}; };
  aiConfigService.getTenantBusinessHoursSettings = async () => ({ openTime: '07:00', closeTime: '20:00' });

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
    const base = `http://127.0.0.1:${server.address().port}`;
    const readBh = await fetch(`${base}/config/business-hours`);
    assert.equal(readBh.status, 200);

    const writeBh = await fetch(`${base}/config/business-hours`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ openTime: '10:00' }),
    });
    assert.equal(writeBh.status, 403);

    const writeAbs = await fetch(`${base}/config/absence-message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Hack' }),
    });
    assert.equal(writeAbs.status, 403);

    const readAdv = await fetch(`${base}/config/advanced-ai`);
    assert.equal(readAdv.status, 403);

    assert.equal(mutated, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    Object.assign(aiConfigService, original);
  }
});
