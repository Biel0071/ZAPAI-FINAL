'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function clearModule(rel) {
  try {
    delete require.cache[require.resolve(rel)];
  } catch (_) {}
}

function makeMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('analyticsController.getDashboardSummary enforces session isolation (main alias vs strict session) and counts @lid + archived rows while mapping DDD/coords', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];
  const queries = [];

  const mainRows = [
    {
      id: 1,
      remote_jid: '5531999990001@s.whatsapp.net',
      status: 'archived',
      archived: true,
      lead_temperature: 'hot',
      funnel_stage: 'negotiation',
      tags: ['orcamento'],
      notes: 'Endereço de Entrega: Av. Paulista, 1000\nCoordenadas: -23.5614, -46.6559',
      session_id: null,
      lead_id: 101,
      last_message_at: '2026-10-10T14:30:00.000Z',
      updated_at: '2026-10-10T14:30:00.000Z',
      created_at: '2026-10-01T10:00:00.000Z',
      contact_name: 'Maria BH',
      lead_phone: '5531999990001',
      mapped_phone: null,
      resolved_phone: '5531999990001',
    },
    {
      id: 2,
      remote_jid: '153343318048786@lid',
      status: 'open',
      archived: false,
      lead_temperature: 'warm',
      funnel_stage: 'new_lead',
      tags: [],
      notes: '',
      session_id: 'main',
      lead_id: 102,
      last_message_at: '2026-10-11T09:15:00.000Z',
      updated_at: '2026-10-11T09:15:00.000Z',
      created_at: '2026-10-11T09:00:00.000Z',
      contact_name: 'Lead LID Sem Mapa',
      lead_phone: '153343318048786@lid',
      mapped_phone: null,
      resolved_phone: '153343318048786@lid',
    },
    {
      id: 3,
      remote_jid: '253343318048799@lid',
      status: 'closed',
      archived: false,
      lead_temperature: 'hot',
      funnel_stage: 'closed',
      tags: ['fechado'],
      notes: 'Coordenadas: -19.9208, -43.9378',
      session_id: 'main',
      lead_id: 103,
      last_message_at: '2026-10-12T20:00:00.000Z',
      updated_at: '2026-10-12T20:00:00.000Z',
      created_at: '2026-10-12T19:00:00.000Z',
      contact_name: 'Lead LID Mapeado SP',
      lead_phone: '253343318048799@lid',
      mapped_phone: '5511988887777',
      resolved_phone: '5511988887777',
    },
    {
      id: 4,
      remote_jid: '120363000000000@g.us',
      status: 'open',
      archived: false,
      lead_temperature: 'cold',
      funnel_stage: 'new_lead',
      tags: [],
      notes: '',
      session_id: 'main',
      lead_id: 104,
      last_message_at: '2026-10-12T03:00:00.000Z',
      updated_at: '2026-10-12T03:00:00.000Z',
      created_at: '2026-10-12T03:00:00.000Z',
      contact_name: 'Grupo Obra',
      lead_phone: '120363000000000@g.us',
      mapped_phone: null,
      resolved_phone: '120363000000000@g.us',
    },
  ];

  const materialRows = [
    {
      id: 50,
      remote_jid: '5541999991111@s.whatsapp.net',
      status: 'open',
      archived: false,
      lead_temperature: 'warm',
      funnel_stage: 'qualificacao',
      tags: [],
      notes: '',
      session_id: 'material',
      lead_id: 201,
      last_message_at: '2026-10-12T15:00:00.000Z',
      updated_at: '2026-10-12T15:00:00.000Z',
      created_at: '2026-10-12T15:00:00.000Z',
      contact_name: 'Cliente Curitiba',
      lead_phone: '5541999991111',
      mapped_phone: null,
      resolved_phone: '5541999991111',
    },
  ];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: [] }),
      pool: {
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (params[1] === 'material') return { rows: materialRows };
          return { rows: mainRows };
        },
      },
    },
  };

  clearModule('../src/api/controllers/analyticsController');
  const controller = require('../src/api/controllers/analyticsController');

  try {
    // 1. Session 'main' includes NULL/empty session_id + archived + @lid totals
    const resMain = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { sessionId: 'main', dateRange: 'all' }, app: { locals: { store: {} } } },
      resMain
    );
    assert.equal(resMain.statusCode, 200);
    assert.match(queries[0].sql, /c\.session_id = \$2 OR c\.session_id IS NULL OR c\.session_id = ''/);
    assert.match(queries[0].sql, /COALESCE\(c\.last_message_at, c\.updated_at, c\.created_at\)/);
    assert.equal(queries[0].params[0], 'tenant-1');
    assert.equal(resMain.body.sessionId, 'main');
    assert.equal(resMain.body.summary.totalConversations, 4);
    assert.equal(resMain.body.summary.activeQueue, 2); // id 2 & 4 open; id 1 archived, id 3 closed
    assert.equal(resMain.body.summary.hotLeadsCount, 1); // id 1 negotiation
    assert.equal(resMain.body.summary.closedLeadsCount, 1); // id 3 closed
    assert.equal(resMain.body.summary.temperatures.hot, 2);
    assert.equal(resMain.body.summary.temperatures.warm, 1);
    assert.equal(resMain.body.summary.temperatures.cold, 1);
    assert.equal(resMain.body.summary.hourlyData.length, 4);
    assert.equal(resMain.body.summary.topDeals.length, 2);

    // Geo map ignores unresolved @lid (id 2) and @g.us (id 4), maps id 1 (DDD 31) and id 3 (resolved LID -> DDD 11)
    assert.equal(resMain.body.map.totalMapped, 2);
    assert.equal(resMain.body.map.activeStates, 2);
    assert.equal(resMain.body.map.identifiedDdds, 2);
    assert.equal(resMain.body.map.topRegionLabel, 'Sudeste (100%)');
    assert.equal(resMain.body.map.leadPins.length, 2);
    assert.equal(resMain.body.map.mappedLeads.length, 2);
    const resolvedLidMapped = resMain.body.map.mappedLeads.find((l) => l.id === 3);
    assert.equal(resolvedLidMapped?.mapped_phone, '5511988887777');
    assert.equal(resolvedLidMapped?.ddd, '11');

    // 2. Session 'material' strictly filters by session_id = $2 (no NULL/empty fallback)
    const resMat = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { sessionId: 'material', dateRange: 'all' }, app: { locals: { store: {} } } },
      resMat
    );
    assert.equal(resMat.statusCode, 200);
    assert.doesNotMatch(queries[1].sql, /c\.session_id IS NULL/);
    assert.deepEqual(queries[1].params, ['tenant-1', 'material']);
    assert.equal(resMat.body.sessionId, 'material');
    assert.equal(resMat.body.summary.totalConversations, 1);
    assert.equal(resMat.body.map.totalMapped, 1);
    assert.equal(resMat.body.map.stateRows[0].label, 'Paraná');
    assert.equal(resMat.body.map.topRegionLabel, 'Sul (100%)');

    // 3. Invalid custom range returns 400
    const resInvalid = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { dateRange: 'custom', startDate: '2026-10-20', endDate: '2026-10-01' }, app: { locals: { store: {} } } },
      resInvalid
    );
    assert.equal(resInvalid.statusCode, 400);
  } finally {
    clearModule('../src/api/controllers/analyticsController');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});

test('analyticsController.getDashboardSummary caps mappedLeads at 500 and filters by timeStart/timeEnd', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];

  const manyRows = Array.from({ length: 550 }, (_, idx) => ({
    id: idx + 1,
    remote_jid: `551199999${String(idx).padStart(4, '0')}@s.whatsapp.net`,
    status: 'open',
    archived: false,
    lead_temperature: 'cold',
    funnel_stage: 'new_lead',
    tags: [],
    notes: '',
    session_id: 'main',
    lead_id: idx + 1,
    last_message_at: idx % 2 === 0 ? '2026-10-12T10:30:00' : '2026-10-12T22:30:00',
    updated_at: '2026-10-12T10:30:00',
    created_at: '2026-10-12T10:30:00',
    contact_name: `Lead ${idx + 1}`,
    lead_phone: `551199999${String(idx).padStart(4, '0')}`,
    mapped_phone: null,
    resolved_phone: `551199999${String(idx).padStart(4, '0')}`,
  }));

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: [] }),
      pool: { query: async () => ({ rows: manyRows }) },
    },
  };

  clearModule('../src/api/controllers/analyticsController');
  const controller = require('../src/api/controllers/analyticsController');

  try {
    const resAll = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { sessionId: 'main', dateRange: 'all' }, app: { locals: { store: {} } } },
      resAll
    );
    assert.equal(resAll.body.summary.totalConversations, 550);
    assert.equal(resAll.body.map.totalMapped, 550);
    assert.equal(resAll.body.map.mappedLeads.length, 500);

    const resMorning = makeMockRes();
    await controller.getDashboardSummary(
      {
        authTenantId: 'tenant-1',
        query: { sessionId: 'main', dateRange: 'all', timeStart: '08:00', timeEnd: '12:00' },
        app: { locals: { store: {} } },
      },
      resMorning
    );
    assert.equal(resMorning.body.summary.totalConversations, 275);
  } finally {
    clearModule('../src/api/controllers/analyticsController');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});

test('metricsTracker.recalcMetricsFromDB scopes main/default with NULL/empty fallback and keeps other sessions strict', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];
  const executed = [];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        executed.push({ sql, params });
        return { rows: [{ total: 10 }] };
      },
      pool: { query: async () => ({ rows: [] }) },
    },
  };

  clearModule('../services/metricsTracker');
  const metricsTracker = require('../services/metricsTracker');

  try {
    await metricsTracker.recalcMetricsFromDB({ databaseEnabled: true }, { companyId: 'tenant-x', sessionId: 'main', force: true });
    assert.ok(executed.slice(0, 5).every((q) => q.sql.includes("session_id IS NULL OR session_id = ''")));

    executed.length = 0;
    await metricsTracker.recalcMetricsFromDB({ databaseEnabled: true }, { companyId: 'tenant-x', sessionId: 'rh', force: true });
    assert.ok(executed.slice(0, 5).every((q) => !q.sql.includes('session_id IS NULL') && q.params.includes('rh')));
  } finally {
    clearModule('../services/metricsTracker');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});

test('analyticsController.getDashboardSummary never leaks unresolved bare LID digits or group JIDs as mapped_phone/DDD and bounds yesterday before midnight', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];
  const queries = [];

  const rows = [
    {
      id: 452,
      remote_jid: '35047050576003@lid',
      status: 'open',
      archived: false,
      lead_temperature: 'warm',
      funnel_stage: 'new_lead',
      tags: [],
      notes: 'Coordenadas: -23.5505, -46.6333',
      session_id: 'main',
      lead_id: 217,
      last_message_at: '2026-10-12T11:00:00.000Z',
      updated_at: '2026-10-12T11:00:00.000Z',
      created_at: '2026-10-12T11:00:00.000Z',
      contact_name: '@owanderbruno',
      lead_phone: '35047050576003', // bare LID digits without @lid suffix (real DB pattern)
      mapped_phone: null,
      resolved_phone: '35047050576003',
    },
    {
      id: 1509,
      remote_jid: '120363404793184589@g.us',
      status: 'open',
      archived: false,
      lead_temperature: 'cold',
      funnel_stage: 'new_lead',
      tags: [],
      notes: '',
      session_id: 'main',
      lead_id: 555,
      last_message_at: '2026-10-12T12:00:00.000Z',
      updated_at: '2026-10-12T12:00:00.000Z',
      created_at: '2026-10-12T12:00:00.000Z',
      contact_name: 'Grupo Obra',
      lead_phone: '120363404793184589', // bare group digits without @g.us
      mapped_phone: null,
      resolved_phone: '120363404793184589',
    },
  ];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: [] }),
      pool: {
        query: async (sql, params) => {
          queries.push({ sql, params });
          return { rows };
        },
      },
    },
  };

  clearModule('../src/api/controllers/analyticsController');
  const controller = require('../src/api/controllers/analyticsController');

  try {
    const res = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { sessionId: 'main', dateRange: 'yesterday' }, app: { locals: { store: {} } } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.match(queries[0].sql, /SPLIT_PART\(SPLIT_PART\(c\.remote_jid, '@', 1\), ':', 1\)/);
    // yesterday end timestamp must be strictly before today 00:00:00.000 (ending .999)
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    assert.equal(new Date(queries[0].params[3]).getTime(), startOfToday.getTime() - 1);

    assert.equal(res.body.summary.totalConversations, 2);
    assert.equal(res.body.map.totalMapped, 0);
    assert.equal(res.body.map.leadPins.length, 1);
    assert.equal(res.body.map.mappedLeads.length, 1);
    assert.equal(res.body.map.mappedLeads[0].mapped_phone, null);
    assert.equal(res.body.map.mappedLeads[0].ddd, null);
  } finally {
    clearModule('../src/api/controllers/analyticsController');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});

test('analyticsController.getDashboardSummary never leaks bare-digit LID or @g.us from lead_phone into mapped_phone/DDD', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const prevDb = require.cache[dbPath];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query: async () => ({ rows: [] }),
      pool: {
        query: async () => ({
          rows: [
            {
              id: 10,
              remote_jid: '35047050576003@lid',
              status: 'open',
              archived: false,
              lead_temperature: 'warm',
              funnel_stage: 'new_lead',
              tags: [],
              notes: 'Coordenadas: -23.55, -46.63',
              session_id: 'main',
              lead_id: 217,
              last_message_at: '2026-10-12T12:00:00.000Z',
              updated_at: '2026-10-12T12:00:00.000Z',
              created_at: '2026-10-12T12:00:00.000Z',
              contact_name: '@owanderbruno',
              lead_phone: '35047050576003',
              mapped_phone: null,
              resolved_phone: '35047050576003',
            },
            {
              id: 11,
              remote_jid: '5531999998888@g.us',
              status: 'open',
              archived: false,
              lead_temperature: 'cold',
              funnel_stage: 'new_lead',
              tags: [],
              notes: '',
              session_id: 'main',
              lead_id: 218,
              last_message_at: '2026-10-12T13:00:00.000Z',
              updated_at: '2026-10-12T13:00:00.000Z',
              created_at: '2026-10-12T13:00:00.000Z',
              contact_name: 'Grupo Fake 5531',
              lead_phone: '5531999998888',
              mapped_phone: null,
              resolved_phone: '5531999998888',
            },
          ],
        }),
      },
    },
  };

  clearModule('../src/api/controllers/analyticsController');
  const controller = require('../src/api/controllers/analyticsController');

  try {
    const res = makeMockRes();
    await controller.getDashboardSummary(
      { authTenantId: 'tenant-1', query: { sessionId: 'main', dateRange: 'all' }, app: { locals: { store: {} } } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.summary.totalConversations, 2);
    assert.equal(res.body.map.totalMapped, 0);
    assert.equal(res.body.map.mappedLeads.length, 1);
    assert.equal(res.body.map.mappedLeads[0].id, 10);
    assert.equal(res.body.map.mappedLeads[0].mapped_phone, null);
    assert.equal(res.body.map.mappedLeads[0].ddd, null);
  } finally {
    clearModule('../src/api/controllers/analyticsController');
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
});
