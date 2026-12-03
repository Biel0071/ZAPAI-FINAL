'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

function clearModule(rel) {
  try {
    delete require.cache[require.resolve(rel)];
  } catch (_) {}
}

test('baileysRuntimePatch.patchChatUtilsQuickReply idempotently patches processSyncAction and emits quick-replies.upsert', async () => {
  const { patchChatUtilsQuickReply } = require('../services/whatsapp/connection/baileysRuntimePatch');
  const chatUtilsPath = require.resolve('@whiskeysockets/baileys/lib/Utils/chat-utils.js');
  const originalSource = await fs.readFile(chatUtilsPath, 'utf8');

  const patchedOnce = patchChatUtilsQuickReply(originalSource);
  assert.ok(patchedOnce.code.includes("ev.emit('quick-replies.upsert'"));

  const patchedTwice = patchChatUtilsQuickReply(patchedOnce.code);
  assert.equal(patchedTwice.updated, false);
  assert.equal(patchedTwice.code, patchedOnce.code);

  // Extract processSyncAction from patched source and execute it with a mocked EventEmitter
  const idx = patchedOnce.code.indexOf('export const processSyncAction =');
  assert.ok(idx > -1, 'processSyncAction export should exist');
  const fnSource = patchedOnce.code
    .slice(idx)
    .replace('export const processSyncAction =', 'const processSyncAction =')
    .replace('//# sourceMappingURL=chat-utils.js.map', '') + '\nprocessSyncAction;';

  const sandbox = {
    LabelAssociationType: { Chat: 'label_jid', Message: 'label_message' },
    isJidUser: (v) => String(v || '').endsWith('@s.whatsapp.net'),
    toNumber: (v) => Number(v || 0),
  };
  const processSyncAction = vm.runInNewContext(fnSource, sandbox);

  const ev = new EventEmitter();
  const received = [];
  ev.on('quick-replies.upsert', (items) => received.push(...items));

  processSyncAction(
    {
      index: ['quick_reply', 'qr-pix'],
      syncAction: {
        value: {
          quickReplyAction: {
            shortcut: '/pix',
            message: 'Chave Pix: 123456',
            keywords: ['pagamento', 'pix'],
            count: 7,
            deleted: false,
          },
        },
      },
    },
    ev,
    {},
    undefined,
    null
  );

  processSyncAction(
    {
      index: ['quick_reply', 'qr-old'],
      syncAction: {
        value: {
          quickReplyAction: {
            shortcut: '/antigo',
            message: '',
            keywords: [],
            count: 0,
            deleted: true,
          },
        },
      },
    },
    ev,
    {},
    undefined,
    null
  );

  assert.equal(received.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(received[0])), {
    id: 'qr-pix',
    shortcut: '/pix',
    message: 'Chave Pix: 123456',
    keywords: ['pagamento', 'pix'],
    count: 7,
    deleted: false,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(received[1])), {
    id: 'qr-old',
    shortcut: '/antigo',
    message: '',
    keywords: [],
    count: 0,
    deleted: true,
  });
});

test('labelsSync.mapQuickReplyAction and quickReplyService.importWhatsappQuickReplies handle upsert and deleted=true per company+session', async () => {
  const { mapQuickReplyAction } = require('../services/whatsapp/labelsSync');

  assert.deepEqual(
    mapQuickReplyAction({ shortcut: '/pix', message: ' Chave CNPJ ', keywords: ['pag'], deleted: false }),
    { shortcut: 'pix', message: 'Chave CNPJ', keywords: ['pag'], deleted: false }
  );
  assert.deepEqual(
    mapQuickReplyAction({ shortcut: '/antigo', message: '', keywords: [], deleted: true }),
    { shortcut: 'antigo', message: '', keywords: [], deleted: true }
  );
  assert.equal(mapQuickReplyAction({ shortcut: '/vazio', message: '  ', deleted: false }), null);

  const fsId = require.resolve('fs/promises');
  const dbId = require.resolve('../src/infrastructure/config/database');
  const aiId = require.resolve('../src/infrastructure/config/ai');
  const mediaId = require.resolve('../services/enterprise/media-service');
  const qrServicePath = '../services/quickReplyService';

  const prev = {
    fs: require.cache[fsId],
    db: require.cache[dbId],
    ai: require.cache[aiId],
    media: require.cache[mediaId],
  };

  let storedJson = '[]';
  const dbRows = new Map();
  const deletedSql = [];

  require.cache[fsId] = {
    id: fsId,
    filename: fsId,
    loaded: true,
    exports: {
      mkdir: async () => {},
      access: async () => {},
      readFile: async () => storedJson,
      writeFile: async (_p, content) => { storedJson = content; },
      rename: async () => {},
    },
  };
  require.cache[aiId] = { id: aiId, filename: aiId, loaded: true, exports: {} };
  require.cache[mediaId] = {
    id: mediaId,
    filename: mediaId,
    loaded: true,
    exports: { normalizeMediaReference: (v) => v, canAccessMedia: async () => true, findMediaFile: async () => '/f' },
  };
  require.cache[dbId] = {
    id: dbId,
    filename: dbId,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        if (/INSERT INTO quick_replies/.test(sql)) {
          dbRows.set(params[0], {
            id: params[0],
            company_id: params[1],
            title: params[2],
            content: params[3],
            category: params[4],
            tags: params[5],
            session_id: params[6],
            store_id: params[7],
            scope_level: params[8],
          });
          return { rows: [{ id: params[0] }] };
        }
        if (/DELETE FROM quick_replies/.test(sql)) {
          deletedSql.push(params);
          const existing = dbRows.get(params[0]);
          if (existing && existing.company_id === params[1]) dbRows.delete(params[0]);
          return { rows: [] };
        }
        if (/SELECT \* FROM quick_replies/.test(sql)) {
          return { rows: [...dbRows.values()].filter((r) => r.company_id === params[0]) };
        }
        return { rows: [] };
      },
      pool: { query: async () => ({ rows: [] }) },
    },
  };

  clearModule(qrServicePath);
  const qrService = require(qrServicePath);

  try {
    await qrService.createQuickReply({
      companyId: 'tenant-1',
      title: 'Manual',
      content: 'Resposta do sistema',
      category: 'general',
      sessionId: 'material',
    });

    const imported = await qrService.importWhatsappQuickReplies(
      'tenant-1',
      [
        { shortcut: '/pix', message: 'Pix 123', keywords: ['pag'] },
        { shortcut: '/horario', message: '8h as 18h' },
      ],
      { sessionId: 'material' }
    );
    assert.deepEqual(imported, { created: 2, updated: 0, skipped: 0 });

    // Other session must not be deleted by material deletion
    await qrService.importWhatsappQuickReplies(
      'tenant-1',
      [{ shortcut: '/pix', message: 'Pix RH' }],
      { sessionId: 'rh' }
    );

    const afterDelete = await qrService.importWhatsappQuickReplies(
      'tenant-1',
      [{ shortcut: '/pix', message: '', deleted: true }],
      { sessionId: 'material' }
    );
    assert.deepEqual(afterDelete, { created: 0, updated: 0, skipped: 0, deleted: 1 });
    assert.equal(deletedSql.length, 1);

    const matList = await qrService.listQuickReplies({ companyId: 'tenant-1', sessionId: 'material', role: 'admin' });
    assert.ok(!matList.some((i) => i.shortcut === 'pix'));
    assert.ok(matList.some((i) => i.shortcut === 'horario' && i.source === 'whatsapp'));
    assert.ok(matList.some((i) => i.title === 'Manual' && i.source === 'system'));

    const rhList = await qrService.listQuickReplies({ companyId: 'tenant-1', sessionId: 'rh', role: 'admin' });
    assert.ok(rhList.some((i) => i.shortcut === 'pix' && i.content === 'Pix RH'));
  } finally {
    clearModule(qrServicePath);
    if (prev.fs) require.cache[fsId] = prev.fs; else delete require.cache[fsId];
    if (prev.db) require.cache[dbId] = prev.db; else delete require.cache[dbId];
    if (prev.ai) require.cache[aiId] = prev.ai; else delete require.cache[aiId];
    if (prev.media) require.cache[mediaId] = prev.media; else delete require.cache[mediaId];
  }
});

test('pipeline + stableSession + identifiers + contactsEngine extract real Baileys 6.7.23 LID<->PN pairs without sock.lidMapping', async () => {
  const lidMapperPath = require.resolve('../services/whatsapp/shared/lidMapper');
  const prevMapper = require.cache[lidMapperPath];
  const savedMappings = [];

  require.cache[lidMapperPath] = {
    id: lidMapperPath,
    filename: lidMapperPath,
    loaded: true,
    exports: {
      saveMapping: async (lid, pn, companyId) => {
        savedMappings.push({ lid, pn, companyId });
      },
      init: async () => {},
      getPhoneForLid: async () => null,
    },
  };

  clearModule('../services/whatsapp/inbound/pipeline');
  clearModule('../services/whatsapp/connection/stableSession');
  clearModule('../services/whatsapp/shared/identifiers');
  clearModule('../services/contactsEngine');

  const pipeline = require('../services/whatsapp/inbound/pipeline');
  const stableSession = require('../services/whatsapp/connection/stableSession');
  const identifiers = require('../services/whatsapp/shared/identifiers');
  const contactsEngine = require('../services/contactsEngine');
  const { activeSessions } = require('../services/whatsapp/state/registry');

  const prevGlobalLidMap = global.lidToPhoneMap;
  global.lidToPhoneMap = new Map();

  try {
    // 1. extractMessageLidPairs + extractIncomingMessage
    const pairs = pipeline.extractMessageLidPairs({
      key: {
        remoteJid: '153343318048786@lid',
        senderPn: '5531993807167@s.whatsapp.net',
      },
    });
    assert.deepEqual(pairs, [['153343318048786@lid', '5531993807167@s.whatsapp.net']]);

    const groupPairs = pipeline.extractMessageLidPairs({
      key: {
        remoteJid: '120363000000@g.us',
        participant: '998877665544332@lid',
        participantPn: '5511988887777@s.whatsapp.net',
      },
    });
    assert.deepEqual(groupPairs, [['998877665544332@lid', '5511988887777@s.whatsapp.net']]);

    const extracted = await pipeline.extractIncomingMessage(
      {
        key: {
          id: 'msg-lid-1',
          remoteJid: '153343318048786@lid',
          senderPn: '5531993807167@s.whatsapp.net',
          fromMe: false,
        },
        pushName: 'Cliente Real',
        messageTimestamp: 1728000000,
        message: { conversation: 'Oi, tem cimento?' },
      },
      { companyId: 'tenant-a', skipMediaDownload: true }
    );
    assert.equal(extracted.phone, '5531993807167');
    assert.ok(savedMappings.some((m) => m.lid === '153343318048786@lid' && m.pn === '5531993807167@s.whatsapp.net' && m.companyId === 'tenant-a'));

    // 2. processContactForLidMapping handles lidJid & pnJid
    stableSession.processContactForLidMapping(
      { id: '5521999998888@s.whatsapp.net', lidJid: '776655443322110@lid' },
      'tenant-b'
    );
    stableSession.processContactForLidMapping(
      { id: '887766554433221@lid', pnJid: '5541988886666@s.whatsapp.net' },
      'tenant-b'
    );
    assert.ok(savedMappings.some((m) => m.lid === '776655443322110' && m.pn === '5521999998888' && m.companyId === 'tenant-b'));
    assert.ok(savedMappings.some((m) => m.lid === '887766554433221' && m.pn === '5541988886666' && m.companyId === 'tenant-b'));

    // 3. identifiers.normalizePhone resolves from realtimeStore.contacts without sock.lidMapping
    activeSessions.__test_lid_sess = {
      companyId: 'tenant-c',
      sock: {}, // no sock.lidMapping property
      realtimeStore: {
        contacts: {
          '5531977776666@s.whatsapp.net': {
            id: '5531977776666@s.whatsapp.net',
            lidJid: '665544332211009@lid',
          },
        },
      },
    };
    const resolvedFromStore = identifiers.normalizePhone('665544332211009@lid');
    assert.equal(resolvedFromStore, '5531977776666');
    assert.ok(savedMappings.some((m) => m.lid === '665544332211009' && m.pn === '5531977776666' && m.companyId === 'tenant-c'));

    // 4. contactsEngine preserves raw.lid / lidJid and prefers pnJid over @lid id
    contactsEngine.clearCache();
    const syncRes = contactsEngine.syncContacts(
      [
        { id: '5511977775555@s.whatsapp.net', lid: '443322110099887@lid', name: 'Carlos' },
        { id: '153343318048786@lid', pnJid: '5531999998888@s.whatsapp.net', name: 'Maria LID' },
      ],
      'main',
      'tenant-a'
    );
    assert.equal(syncRes.created, 2);
    assert.equal(syncRes.synced[0].lid, '443322110099887@lid');
    assert.equal(syncRes.synced[1].phone, '5531999998888');
    assert.equal(syncRes.synced[1].lid, '153343318048786@lid');

    // 5. extractIncomingMessage resolves :0@lid device suffix immediately
    const extractedDevice = await pipeline.extractIncomingMessage(
      {
        key: {
          id: 'msg-lid-dev-1',
          remoteJid: '998877665544331@lid',
          senderLid: '998877665544331:0@lid',
          senderPn: '5521988887777@s.whatsapp.net',
          fromMe: false,
        },
        pushName: 'Cliente Device',
        messageTimestamp: 1728000100,
        message: { conversation: 'Oi' },
      },
      { companyId: 'tenant-a', skipMediaDownload: true }
    );
    assert.equal(extractedDevice.phone, '5521988887777');
  } finally {
    delete activeSessions.__test_lid_sess;
    global.lidToPhoneMap = prevGlobalLidMap;
    clearModule('../services/whatsapp/inbound/pipeline');
    clearModule('../services/whatsapp/connection/stableSession');
    clearModule('../services/whatsapp/shared/identifiers');
    clearModule('../services/contactsEngine');
    if (prevMapper) require.cache[lidMapperPath] = prevMapper;
    else delete require.cache[lidMapperPath];
  }
});

test('syncQuickRepliesFromBaileys clears regular app-state version & calls resyncAppState, and webBridgeController falls back to Baileys', async () => {
  const { activeSessions } = require('../services/whatsapp/state/registry');
  const stableSession = require('../services/whatsapp/connection/stableSession');
  const qrServicePath = require.resolve('../services/quickReplyService');
  const prevQr = require.cache[qrServicePath];

  const keySets = [];
  const resyncCalls = [];

  require.cache[qrServicePath] = {
    id: qrServicePath,
    filename: qrServicePath,
    loaded: true,
    exports: {
      listQuickReplies: async () => [{ id: 'wa-qr-1', source: 'whatsapp', sessionId: 'material', shortcut: 'pix' }],
      importWhatsappQuickReplies: async () => ({ created: 1, updated: 0, skipped: 0 }),
    },
  };

  clearModule('../services/whatsapp/connection/stableSession');
  const freshStable = require('../services/whatsapp/connection/stableSession');

  activeSessions.material = {
    companyId: 'tenant-1',
    status: 'connected',
    authState: {
      keys: {
        set: async (patch) => { keySets.push(patch); },
      },
    },
    sock: {
      user: { id: '5531999990000:1@s.whatsapp.net' },
      resyncAppState: async (collections, isInitial) => {
        resyncCalls.push({ collections, isInitial });
      },
      ev: { isBuffering: () => false },
    },
  };

  try {
    // 1. forceResync=false skips when whatsapp replies already exist
    const skipped = await freshStable.syncQuickRepliesFromBaileys('material', 'tenant-1', { forceResync: false });
    assert.equal(skipped.success, true);
    assert.equal(skipped.skipped, true);
    assert.equal(resyncCalls.length, 0);

    // 2. forceResync=true clears regular version and triggers resyncAppState(['regular'], false)
    const forced = await freshStable.syncQuickRepliesFromBaileys('material', 'tenant-1', { forceResync: true });
    assert.equal(forced.success, true);
    assert.equal(forced.synced, true);
    assert.deepEqual(keySets[0], { 'app-state-sync-version': { regular: null } });
    assert.deepEqual(resyncCalls[0], { collections: ['regular'], isInitial: false });

    // 3. Tenant mismatch rejected
    const mismatch = await freshStable.syncQuickRepliesFromBaileys('material', 'tenant-2', { forceResync: true });
    assert.equal(mismatch.success, false);
    assert.equal(mismatch.reason, 'session_tenant_mismatch');

    // 4. webBridgeController.syncQuickReplies falls back to Baileys when Playwright/WebBridge is unavailable
    const extractorPath = require.resolve('../services/webbridge/WebQuickReplyExtractor');
    const prevExtractor = require.cache[extractorPath];
    require.cache[extractorPath] = {
      id: extractorPath,
      filename: extractorPath,
      loaded: true,
      exports: {
        extractQuickReplies: async () => ({
          success: false,
          connected: false,
          reason: 'playwright_unavailable',
        }),
      },
    };
    clearModule('../src/api/controllers/webBridgeController');
    const webBridgeController = require('../src/api/controllers/webBridgeController');

    let status = 200;
    let body = null;
    await webBridgeController.syncQuickReplies(
      { authTenantId: 'tenant-1', body: { sessionId: 'material' } },
      {
        status(code) { status = code; return this; },
        json(payload) { body = payload; return this; },
      }
    );
    assert.equal(status, 200);
    assert.equal(body.success, true);
    assert.equal(body.via, 'baileys');

    // 5. quickRepliesController.syncWhatsappQuickReplies enforces auth & delegates to Baileys
    clearModule('../src/api/controllers/quickRepliesController');
    const quickRepliesController = require('../src/api/controllers/quickRepliesController');
    let qrStatus = 200;
    let qrBody = null;
    await quickRepliesController.syncWhatsappQuickReplies(
      { authTenantId: '', body: { sessionId: 'material' } },
      { status(c) { qrStatus = c; return this; }, json(p) { qrBody = p; return this; } }
    );
    assert.equal(qrStatus, 401);

    qrStatus = 200;
    qrBody = null;
    await quickRepliesController.syncWhatsappQuickReplies(
      { authTenantId: 'tenant-1', body: { sessionId: 'material', forceResync: true } },
      { status(c) { qrStatus = c; return this; }, json(p) { qrBody = p; return this; } }
    );
    assert.equal(qrStatus, 200);
    assert.equal(qrBody.success, true);
    assert.equal(qrBody.via, 'baileys');

    qrStatus = 200;
    qrBody = null;
    await quickRepliesController.syncWhatsappQuickReplies(
      { authTenantId: 'tenant-1', body: { sessionId: 'material', forceResync: 'false' } },
      { status(c) { qrStatus = c; return this; }, json(p) { qrBody = p; return this; } }
    );
    assert.equal(qrStatus, 200);
    assert.equal(qrBody.success, true);
    assert.equal(qrBody.skipped, true);

    // 6. syncQuickRepliesFromBaileys does NOT flush ev if ev was already buffering before resyncAppState
    let flushedCount = 0;
    activeSessions.material.sock.ev = {
      isBuffering: () => true,
      flush: () => { flushedCount += 1; },
    };
    await freshStable.syncQuickRepliesFromBaileys('material', 'tenant-1', { forceResync: true });
    assert.equal(flushedCount, 0);

    clearModule('../src/api/controllers/quickRepliesController');
    clearModule('../src/api/controllers/webBridgeController');
    if (prevExtractor) require.cache[extractorPath] = prevExtractor;
    else delete require.cache[extractorPath];
  } finally {
    delete activeSessions.material;
    clearModule('../services/whatsapp/connection/stableSession');
    if (prevQr) require.cache[qrServicePath] = prevQr;
    else delete require.cache[qrServicePath];
  }
});

test('importWhatsappQuickReplies isolates same shortcut+session across companies without PK collision', async () => {
  const fsId = require.resolve('fs/promises');
  const dbId = require.resolve('../src/infrastructure/config/database');
  const aiId = require.resolve('../src/infrastructure/config/ai');
  const mediaId = require.resolve('../services/enterprise/media-service');
  const qrServicePath = '../services/quickReplyService';

  const prev = {
    fs: require.cache[fsId],
    db: require.cache[dbId],
    ai: require.cache[aiId],
    media: require.cache[mediaId],
  };

  let storedJson = '[]';
  const dbRows = new Map();

  require.cache[fsId] = {
    id: fsId,
    filename: fsId,
    loaded: true,
    exports: {
      mkdir: async () => {},
      access: async () => {},
      readFile: async () => storedJson,
      writeFile: async (_p, content) => { storedJson = content; },
      rename: async () => {},
    },
  };
  require.cache[aiId] = { id: aiId, filename: aiId, loaded: true, exports: {} };
  require.cache[mediaId] = {
    id: mediaId,
    filename: mediaId,
    loaded: true,
    exports: { normalizeMediaReference: (v) => v, canAccessMedia: async () => true, findMediaFile: async () => '/f' },
  };
  require.cache[dbId] = {
    id: dbId,
    filename: dbId,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        if (/INSERT INTO quick_replies/.test(sql)) {
          const existing = dbRows.get(params[0]);
          // Simulate real PostgreSQL: ON CONFLICT (id) DO UPDATE ... WHERE quick_replies.company_id = EXCLUDED.company_id RETURNING id
          if (existing && existing.company_id !== params[1]) {
            return { rows: [] };
          }
          dbRows.set(params[0], {
            id: params[0],
            company_id: params[1],
            title: params[2],
            content: params[3],
            category: params[4],
            tags: params[5],
            session_id: params[6],
            store_id: params[7],
            scope_level: params[8],
          });
          return { rows: [{ id: params[0] }] };
        }
        if (/SELECT \* FROM quick_replies/.test(sql)) {
          return { rows: [...dbRows.values()].filter((r) => r.company_id === params[0]) };
        }
        return { rows: [] };
      },
      pool: { query: async () => ({ rows: [] }) },
    },
  };

  clearModule(qrServicePath);
  const qrService = require(qrServicePath);

  try {
    const resA = await qrService.importWhatsappQuickReplies(
      'company-alpha',
      [{ shortcut: '/pix', message: 'Pix Alpha' }],
      { sessionId: 'main' }
    );
    const resB = await qrService.importWhatsappQuickReplies(
      'company-beta',
      [{ shortcut: '/pix', message: 'Pix Beta' }],
      { sessionId: 'main' }
    );
    assert.deepEqual(resA, { created: 1, updated: 0, skipped: 0 });
    assert.deepEqual(resB, { created: 1, updated: 0, skipped: 0 });

    const listA = await qrService.listQuickReplies({ companyId: 'company-alpha', sessionId: 'main' });
    const listB = await qrService.listQuickReplies({ companyId: 'company-beta', sessionId: 'main' });
    assert.equal(listA[0].content, 'Pix Alpha');
    assert.equal(listB[0].content, 'Pix Beta');
    assert.notEqual(listA[0].id, listB[0].id);
  } finally {
    clearModule(qrServicePath);
    if (prev.fs) require.cache[fsId] = prev.fs; else delete require.cache[fsId];
    if (prev.db) require.cache[dbId] = prev.db; else delete require.cache[dbId];
    if (prev.ai) require.cache[aiId] = prev.ai; else delete require.cache[aiId];
    if (prev.media) require.cache[mediaId] = prev.media; else delete require.cache[mediaId];
  }
});

test('pipeline handles :device LID suffix and contactsEngine prefers pnJid over @lid id', async () => {
  const lidMapperPath = require.resolve('../services/whatsapp/shared/lidMapper');
  const prevMapper = require.cache[lidMapperPath];
  require.cache[lidMapperPath] = {
    id: lidMapperPath,
    filename: lidMapperPath,
    loaded: true,
    exports: { saveMapping: async () => {}, init: async () => {}, getPhoneForLid: async () => null },
  };
  clearModule('../services/whatsapp/inbound/pipeline');
  clearModule('../services/contactsEngine');
  const pipeline = require('../services/whatsapp/inbound/pipeline');
  const contactsEngine = require('../services/contactsEngine');
  const prevGlobalLidMap = global.lidToPhoneMap;
  global.lidToPhoneMap = new Map();

  try {
    const extracted = await pipeline.extractIncomingMessage(
      {
        key: {
          id: 'msg-device-lid',
          remoteJid: '153343318048786@lid',
          senderLid: '153343318048786:0@lid',
          senderPn: '5531988887777@s.whatsapp.net',
        },
        message: { conversation: 'Oi' },
      },
      { companyId: 'tenant-a', skipMediaDownload: true }
    );
    assert.equal(extracted.phone, '5531988887777');

    const entry = contactsEngine.buildContactEntry(
      { id: '153343318048786@lid', pnJid: '5531988887777@s.whatsapp.net', name: 'Contato LID' },
      'main',
      'tenant-a'
    );
    assert.equal(entry.phone, '5531988887777');
    assert.equal(entry.lid, '153343318048786@lid');
  } finally {
    global.lidToPhoneMap = prevGlobalLidMap;
    clearModule('../services/whatsapp/inbound/pipeline');
    clearModule('../services/contactsEngine');
    if (prevMapper) require.cache[lidMapperPath] = prevMapper;
    else delete require.cache[lidMapperPath];
  }
});

test.after(async () => {
  try {
    const db = require('../src/infrastructure/config/database');
    if (typeof db?.pool?.end === 'function') {
      await db.pool.end().catch(() => {});
    }
  } catch (_) {}
});
