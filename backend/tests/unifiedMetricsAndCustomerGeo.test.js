'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

function clearModule(rel) {
  try {
    delete require.cache[require.resolve(rel)];
  } catch (_) {}
}

test('canonicalContactMetrics, contactsService, and getDashboardSummary return identical counts with @lid dedup, archived status normalization, and system row exclusion', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];

  const fixtureRows = [
    {
      id: 1,
      company_id: 'tenant-unify',
      remote_jid: '5531999990001@s.whatsapp.net',
      lead_phone: '5531999990001',
      mapped_phone: null,
      resolved_phone: '5531999990001',
      contact_name: 'Ana BH',
      status: 'open',
      archived: false,
      unread_count: 2,
      ai_enabled: true,
      lead_temperature: 'hot',
      funnel_stage: 'negotiation',
      tags: ['quente'],
      notes: '',
      session_id: 'main',
      lead_id: 11,
      last_message_at: '2026-12-14T10:00:00.000Z',
      updated_at: '2026-12-14T10:00:00.000Z',
      created_at: '2026-12-10T10:00:00.000Z',
      geo_lat: -19.9856,
      geo_lng: -43.8469,
      geo_precision: 'city',
      geo_city: 'Nova Lima',
      geo_state: 'MG',
    },
    // Duplicate of id 1 via @lid mapped to the exact same phone -> must deduplicate to 1 contact!
    {
      id: 2,
      company_id: 'tenant-unify',
      remote_jid: '188888888888888@lid',
      lead_phone: '188888888888888@lid',
      mapped_phone: '5531999990001',
      resolved_phone: '5531999990001',
      contact_name: 'Ana BH LID',
      status: 'open',
      archived: false,
      unread_count: 0,
      ai_enabled: false,
      lead_temperature: 'warm',
      funnel_stage: 'new_lead',
      tags: [],
      notes: '',
      session_id: null,
      lead_id: 12,
      last_message_at: '2026-12-12T10:00:00.000Z',
      updated_at: '2026-12-12T10:00:00.000Z',
      created_at: '2026-12-12T10:00:00.000Z',
    },
    // Archived boolean true even when status is 'open' -> must count under archived!
    {
      id: 3,
      company_id: 'tenant-unify',
      remote_jid: '5511988887777@s.whatsapp.net',
      lead_phone: '5511988887777',
      mapped_phone: null,
      resolved_phone: '5511988887777',
      contact_name: 'Carlos SP',
      status: 'open',
      archived: true,
      unread_count: 0,
      ai_enabled: false,
      lead_temperature: 'warm',
      funnel_stage: 'qualificacao',
      tags: [],
      notes: '',
      session_id: 'main',
      lead_id: 13,
      last_message_at: '2026-12-11T10:00:00.000Z',
      updated_at: '2026-12-11T10:00:00.000Z',
      created_at: '2026-12-11T10:00:00.000Z',
      in_period: false,
    },
    // Group conversation -> counts in baseTotalContacts + baseGroupsCount
    {
      id: 4,
      company_id: 'tenant-unify',
      remote_jid: '120363000000123@g.us',
      lead_phone: '120363000000123@g.us',
      mapped_phone: null,
      resolved_phone: '120363000000123@g.us',
      contact_name: 'Grupo Obra',
      status: 'open',
      archived: false,
      unread_count: 0,
      ai_enabled: false,
      lead_temperature: 'cold',
      funnel_stage: 'new_lead',
      tags: [],
      notes: '',
      session_id: 'main',
      lead_id: 14,
      last_message_at: '2026-12-14T08:00:00.000Z',
      updated_at: '2026-12-14T08:00:00.000Z',
      created_at: '2026-12-14T08:00:00.000Z',
    },
    // status@broadcast must be ignored everywhere
    {
      id: 5,
      company_id: 'tenant-unify',
      remote_jid: 'status@broadcast',
      lead_phone: 'status@broadcast',
      status: 'open',
      archived: false,
      session_id: 'main',
      lead_id: 15,
      last_message_at: '2026-12-14T09:00:00.000Z',
    },
  ];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: fixtureRows }),
      pool: { query: async () => ({ rows: fixtureRows }) },
    },
  };

  try {
    const { queryCanonicalConversationCounts } = require('../services/canonicalContactMetrics');
    const contactsService = require('../services/contactsService');
    clearModule('../src/api/controllers/analyticsController');
    const analyticsController = require('../src/api/controllers/analyticsController');

    const inboxCounts = await queryCanonicalConversationCounts(async () => ({ rows: fixtureRows }), {
      companyId: 'tenant-unify',
      sessionId: 'main',
    });

    const contactsList = contactsService.listContactsFromConversations(fixtureRows, { sessionId: 'main' });
    const contactsActive = contactsList.filter((c) => !c.archived && c.status !== 'archived').length;
    const contactsArchived = contactsList.filter((c) => c.archived || c.status === 'archived').length;

    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    };
    await analyticsController.getDashboardSummary(
      { authTenantId: 'tenant-unify', query: { sessionId: 'main', dateRange: 'today' }, app: { locals: { store: {} } } },
      res
    );

    assert.equal(inboxCounts.total, 3);
    assert.equal(inboxCounts.active, 2);
    assert.equal(inboxCounts.archived, 1);

    assert.equal(contactsList.length, inboxCounts.total);
    assert.equal(contactsActive, inboxCounts.active);
    assert.equal(contactsArchived, inboxCounts.archived);

    assert.equal(res.body.summary.baseTotalContacts, inboxCounts.total);
    assert.equal(res.body.summary.inboxActiveTotal, inboxCounts.active);
    assert.equal(res.body.summary.baseArchivedTotal, inboxCounts.archived);
    assert.deepEqual(res.body.summary.baseTemperatures, { hot: 1, warm: 1, cold: 1 });
    assert.equal(res.body.map.cityRows.some((c) => c.label === 'Nova Lima - MG'), true);
    assert.equal(res.body.map.leadPins.some((p) => p.city === 'Nova Lima' && p.precision === 'city'), true);
  } finally {
    clearModule('../src/api/controllers/analyticsController');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});

test('customerGeoResolver upgrades DDD -> City -> CEP -> Street and ignores [META] noise and garbage sheet cities', async () => {
  const { resolveCustomerGeo, extractAddressSignalsFromText } = require('../services/geo/customerGeoResolver');
  const { isValidBrazilianCityCandidate } = require('../services/geo/brazilCepAndCityCoords');

  // 1. Noise validation
  assert.equal(isValidBrazilianCityCandidate('Grátis, Grátis'), false);
  assert.equal(isValidBrazilianCityCandidate('me dar mais informaçõ'), false);
  assert.equal(isValidBrazilianCityCandidate('AÍ ESTÁ SONHANDO COM U'), false);
  assert.equal(isValidBrazilianCityCandidate('contato com vcs a respei'), false);
  assert.equal(isValidBrazilianCityCandidate('Nova Lima'), true);
  assert.equal(isValidBrazilianCityCandidate('Ponta Porã'), true);

  // Promo slogan should never match ", MA" as Maranhão city
  const promoSignals = extractAddressSignalsFromText('AÍ ESTÁ SONHANDO COM U, MA área gourmet completa');
  assert.equal(promoSignals.city, null);

  // State hint without known municipality name must not infinite-loop
  const stateOnlySignals = extractAddressSignalsFromText('Entrega em algum distrito rural de Minas Gerais sem cidade');
  assert.equal(stateOnlySignals.city, null);

  // Dirty delivery_city + real city inside address resolves to Nova Lima instead of Travessa Uberlândia or noise
  const realSheetGeo = await resolveCustomerGeo({
    conversationId: 11106,
    phone: '5531999990001',
    sheet: {
      delivery_city: 'contato com vcs a respei',
      delivery_address: 'Travessa Uberlândia 15 fazenda do Benito nova Lima Minas Gerais',
    },
    allowNetwork: false,
  });
  assert.equal(realSheetGeo.city, 'Nova Lima');
  assert.equal(realSheetGeo.stateCode, 'MG');

  // [META] filename timestamps should NEVER produce false CEP
  const metaText = 'Pode mandar o catalogo\n[META]{"fileName":"17972563-123-audio.ogg","mediaUrl":"/media/17972563.ogg"}';
  const metaSignals = extractAddressSignalsFromText(metaText);
  assert.equal(metaSignals.cep, null);

  // 2. DDD baseline (31 -> Belo Horizonte, MG) with garbage sheet city ignored
  const dddGeo = await resolveCustomerGeo({
    conversationId: 901,
    phone: '5531999990001',
    sheet: { delivery_city: 'Grátis, Grátis' },
    allowNetwork: false,
  });
  assert.equal(dddGeo.precision, 'ddd');
  assert.equal(dddGeo.stateCode, 'MG');
  assert.equal(dddGeo.city, 'Belo Horizonte');

  // 3. Upgrade to City when customer states city
  const cityGeo = await resolveCustomerGeo({
    conversationId: 902,
    phone: '5531999990001',
    sheet: { delivery_city: 'Nova Lima - MG' },
    allowNetwork: false,
  });
  assert.equal(cityGeo.precision, 'city');
  assert.equal(cityGeo.city, 'Nova Lima');
  assert.equal(cityGeo.stateCode, 'MG');
  assert.ok(cityGeo.lat < -19.95 && cityGeo.lat > -20.02);

  // 4. Upgrade to CEP + Street offline (Mogi das Cruzes prefix 087xx)
  const streetGeo = await resolveCustomerGeo({
    conversationId: 903,
    phone: '5511999990002',
    messagesText: 'Boa tarde! Entrega na Rua Santana, 420 - CEP 08710-610 por favor.',
    allowNetwork: false,
  });
  assert.equal(streetGeo.precision, 'street');
  assert.equal(streetGeo.cep, '08710-610');
  assert.equal(streetGeo.city, 'Mogi das Cruzes');
  assert.equal(streetGeo.stateCode, 'SP');
  assert.match(streetGeo.street, /Rua Santana/i);
});
