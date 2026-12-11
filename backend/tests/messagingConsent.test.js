const test = require('node:test');
const assert = require('node:assert/strict');
const { createMessagingConsentService, classifyConsentKeyword } = require('../services/messagingConsentService');

test('only explicit opt-in, opt-out keywords change consent state', () => {
  assert.equal(classifyConsentKeyword('PARAR'), 'opted_out');
  assert.equal(classifyConsentKeyword('não quero receber mensagens'), 'opted_out');
  assert.equal(classifyConsentKeyword('não quero mais receber'), 'opted_out');
  assert.equal(classifyConsentKeyword('INICIAR'), 'opted_in');
  assert.equal(classifyConsentKeyword('olá, pode parar de me cobrar?'), null);
});

test('campaign sends require explicit consent and remain isolated by company', async () => {
  const rows = new Map();
  const query = async (sql, params) => {
    if (sql.includes('SELECT consent_status')) {
      const statuses = (params[1] || []).map(phone => rows.get(`${params[0]}:${phone}`)).filter(Boolean);
      return { rows: statuses.length ? [{ consent_status: statuses.includes('opted_out') ? 'opted_out' : statuses[0] }] : [] };
    }
    if (sql.includes('INSERT INTO contact_messaging_consents')) {
      for (const phone of params[1]) rows.set(`${params[0]}:${phone}`, params[2]);
      return { rows: [] };
    }
    throw new Error('Unexpected query');
  };
  const service = createMessagingConsentService({ query, normalizePhone: (value) => value.replace(/\D/g, '') });
  assert.equal((await service.checkCampaignConsent('shop-a', '+55 (31) 99999-0000')).reason, 'consent_required');
  await service.saveConsent({ companyId: 'shop-a', phone: '5531999990000', status: 'opted_in', source: 'admin_verified', evidence: 'formulário assinado em 10/12' });
  assert.equal((await service.checkCampaignConsent('shop-a', '5531999990000')).allowed, true);
  assert.equal((await service.checkCampaignConsent('shop-b', '5531999990000')).reason, 'consent_required');
  await service.recordInboundMessage({ companyId: 'shop-a', phone: '5531999990000', text: 'PARAR', messageId: 'm-1' });
  assert.equal((await service.checkCampaignConsent('shop-a', '5531999990000')).reason, 'opted_out');
  await assert.rejects(service.saveConsent({ companyId: 'shop-a', phone: '5531999990000', status: 'opted_in', source: 'admin_verified', evidence: 'curta' }), /evidência/);
});

test('campaign consent lookup fails closed when persistence is unavailable', async () => {
  const service = createMessagingConsentService({ query: async () => { throw new Error('db offline'); }, normalizePhone: (value) => value });
  await assert.rejects(service.checkCampaignConsent('shop-a', '123'), /db offline/);
});
