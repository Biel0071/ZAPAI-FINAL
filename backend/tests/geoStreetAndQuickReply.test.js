'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const customerGeoResolver = require('../services/geo/customerGeoResolver');
const quickReplyService = require('../services/quickReplyService');
const quickReplyCapability = require('../services/quickReplyCapability');
const { emitAIResponseProgress } = require('../services/aiResponseProgressService');

test('customerGeoResolver resolves CEP + neighborhood + exact street coordinates from street-only text', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const str = String(url);
    if (str.includes('viacep.com.br/ws/MG/')) {
      return {
        ok: true,
        json: async () => ([
          {
            cep: '33822-722',
            logradouro: 'Avenida José Carlos Costa',
            bairro: 'Vereda',
            localidade: 'Ribeirão das Neves',
            uf: 'MG',
          },
        ]),
      };
    }
    if (str.includes('brasilapi.com.br/api/cep/v2/33822722')) {
      return {
        ok: true,
        json: async () => ({
          cep: '33822722',
          city: 'Ribeirão das Neves',
          state: 'MG',
          neighborhood: 'Vereda',
          street: 'Avenida José Carlos Costa',
          location: { coordinates: {} },
        }),
      };
    }
    if (str.includes('nominatim.openstreetmap.org/search')) {
      return {
        ok: true,
        json: async () => ([
          {
            lat: '-19.780123',
            lon: '-44.089456',
          },
        ]),
      };
    }
    return { ok: false, json: async () => null };
  };

  try {
    const resolved = await customerGeoResolver.resolveCustomerGeo({
      conversationId: 77701,
      phone: '5531999990001',
      messagesText: 'Entregar na Av. José Carlos Costa, 916 - Vereda, Ribeirão das Neves - MG',
      allowNetwork: true,
    });

    assert.equal(resolved.precision, 'street');
    assert.equal(resolved.cep, '33822-722');
    assert.equal(resolved.city, 'Ribeirão das Neves');
    assert.equal(resolved.stateCode, 'MG');
    assert.equal(resolved.neighborhood, 'Vereda');
    assert.equal(resolved.lat, -19.780123);
    assert.equal(resolved.lng, -44.089456);
  } finally {
    global.fetch = originalFetch;
  }
});

test('customerGeoResolver upgrades DDD to IP location and preserves monotonic PRECISION_RANK', async () => {
  const ranks = customerGeoResolver.PRECISION_RANK;
  assert.ok(ranks.none < ranks.ddd);
  assert.ok(ranks.ddd < ranks.ip);
  assert.ok(ranks.ip < ranks.city);
  assert.ok(ranks.city < ranks.neighborhood);
  assert.ok(ranks.neighborhood < ranks.cep);
  assert.ok(ranks.cep < ranks.street);

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('ipwho.is/177.22.10.5')) {
      return {
        ok: true,
        json: async () => ({
          success: true,
          country_code: 'BR',
          region_code: 'SP',
          city: 'Campinas',
          latitude: -22.9056,
          longitude: -47.0608,
        }),
      };
    }
    return { ok: false, json: async () => null };
  };

  try {
    const resolved = await customerGeoResolver.resolveCustomerGeo({
      conversationId: 77702,
      phone: '5511999990002',
      ip: '177.22.10.5',
      allowNetwork: true,
    });

    assert.equal(resolved.precision, 'ip');
    assert.equal(resolved.city, 'Campinas');
    assert.equal(resolved.stateCode, 'SP');
    assert.ok(Math.abs(resolved.lat - (-22.9056)) < 0.02);
  } finally {
    global.fetch = originalFetch;
  }
});

test('quickReplyCapability matches photo requests to CHURRAS and closure requests to DADOS ENTREGA', async () => {
  const origList = quickReplyService.listQuickReplies;
  quickReplyService.listQuickReplies = async () => ([
    {
      id: 'qr-churras',
      companyId: 'default',
      title: 'CHURRAS',
      category: 'SCRIPTS',
      items: [
        { type: 'text', value: 'Olá! Promoção da churrasqueira trio R$990,00!' },
        { type: 'image', value: '/uploads/quick_replies/churras_2.png' },
        { type: 'image', value: '/uploads/quick_replies/churras_4.jpg' },
      ],
    },
    {
      id: 'qr-dados',
      companyId: 'default',
      title: 'DADOS ENTREGA',
      category: 'PRODUTOS',
      items: [
        { type: 'text', value: 'Dados para entrega: Nome completo, Endereço completo, CEP' },
      ],
    },
  ]);

  try {
    const photoMatch = await quickReplyCapability.findBestMatchForContext({
      message: 'oi, me manda fotos da churrasqueira?',
      companyId: 'default',
    });
    assert.ok(photoMatch, 'Must match CHURRAS quick reply for photo request');
    assert.equal(photoMatch.id, 'qr-churras');
    assert.equal(photoMatch.requestedMediaType, 'image');
    assert.equal(photoMatch.selectedMediaItem?.value, '/uploads/quick_replies/churras_2.png');

    const closeMatch = await quickReplyCapability.findBestMatchForContext({
      message: 'quero fechar e passar meus dados para entrega',
      companyId: 'default',
    });
    assert.ok(closeMatch, 'Must match DADOS ENTREGA for closing intent');
    assert.equal(closeMatch.id, 'qr-dados');
  } finally {
    quickReplyService.listQuickReplies = origList;
  }
});

test('automationEngine allows 24h attendance outside 07h-20h when business_hours has aiAttend24h: true', async () => {
  const source = fs.readFileSync(require.resolve('../services/automationEngine'), 'utf8');
  let aiCalled = 0;

  const deps = {
    './ai.service': {
      getAIIntegrationStatus: async () => ({ aiOn: true }),
      processAI: async () => {
        aiCalled += 1;
        return { reply: 'Boa noite! Posso ajudar com sua cotação agora.', analysis: {} };
      },
    },
    '../src/infrastructure/config/aiToggle': { getAutomationPermission: async () => ({ allowed: true }) },
    './sessionManager': { getSession: () => ({ companyId: 'default', systemConnected: true, automationPaused: false }) },
    '../src/data/repositories/contactRepository': { isLeadBlocked: async () => false },
    '../src/data/repositories/conversationRepository': { getConversationByPhone: async () => ({ id: 101, ai_enabled: true }) },
    '../src/data/repositories/systemSettingsRepository': {
      getSetting: async (k) => k === 'business_hours' ? { value: JSON.stringify({ aiAttend24h: true, autoReplyOutsideHours: false }) } : null,
    },
    './crm-intelligence': { processIncomingMessage: async () => ({ leadHistory: [], analysis: {} }) },
    '../src/messaging/inbox/inbox/services/ConversationRuntimeService': { refreshExpiredHumanTakeover: () => ({ runtime: {} }) },
    '../src/infrastructure/config/businessHours': {
      businessHours: { open: '07:00', close: '20:00', autoReplyOutsideHours: true },
      isBusinessOpen: () => false,
    },
    '../src/ai/agents/services/aiAgentService': {
      listAgents: async () => [{ key: 'camila', name: 'Camila', active: true, sessionIds: ['main'] }],
      getActiveAgentsSync: () => [{ key: 'camila', name: 'Camila', active: true, sessionIds: ['main'] }],
    },
    './salesStrategyEngine': { generateSalesStrategy: () => ({}) },
    './aiAntiRepetitionService': {
      extractRecentBotReplies: () => [],
      sanitizeAndVaryBotReply: (r) => r,
    },
    './outboundQueueService': { enqueue: async () => ({ id: 'q1' }), enqueueBatch: async () => ([]) },
    './aiResponseProgressService': { emitAIResponseProgress },
    '../src/ai/agents/engine/delayEngine': { getTypingDelayMs: () => 0 },
  };

  const mod = { exports: {} };
  vm.runInNewContext(
    source,
    { module: mod, exports: mod.exports, console: { log() {}, warn() {}, error() {} }, require: (n) => deps[n] || {}, process: { env: {} }, global: {}, Map, Date, Math },
    { filename: 'automationEngine.js' }
  );

  await mod.exports.processMessage({
    payload: { phone: '5531999990099', text: 'Boa noite, tem churrasqueira?', companyId: 'default' },
    conversation: { id: 101, company_id: 'default', ai_enabled: true },
    sessionId: 'main',
    store: { io: { to: () => ({ emit() {} }) } },
  });

  assert.equal(aiCalled, 1, 'Camila must attend live at night when aiAttend24h=true in system_settings');
});

test('sessionManager.disposeSession preserves automation_paused on reconnect and only pauses on logout/explicit pause', async () => {
  const sessionRepository = require('../src/data/repositories/sessionRepository');
  const sessionRegistry = require('../services/sessionRegistry');
  const sessionManager = require('../services/sessionManager');

  const origSetPaused = sessionRepository.setAutomationPaused;
  const origSetDisconnected = sessionRegistry.setDisconnected;
  const origPersistSession = sessionRegistry.persistSession;
  const origRemoveSession = sessionRegistry.removeSession;
  const pauseCalls = [];

  sessionRepository.setAutomationPaused = async (sid, cid, paused) => {
    pauseCalls.push({ sid, cid, paused });
    return true;
  };
  sessionRegistry.setDisconnected = () => {};
  sessionRegistry.persistSession = async () => {};
  sessionRegistry.removeSession = async () => {};

  try {
    sessionManager.setSession('reconnect_test_sess', {
      sessionId: 'reconnect_test_sess',
      id: 'reconnect_test_sess',
      companyId: 'default',
      status: 'connected',
      automationPaused: false,
    });

    await sessionManager.disposeSession('reconnect_test_sess', { preserveReconnectAttempts: true });
    assert.equal(pauseCalls.length, 0, 'Automatic reconnect dispose must NOT pause session automations');

    sessionManager.setSession('logout_test_sess', {
      sessionId: 'logout_test_sess',
      id: 'logout_test_sess',
      companyId: 'default',
      status: 'connected',
      automationPaused: false,
    });

    await sessionManager.disposeSession('logout_test_sess', { logout: true });
    assert.deepEqual(pauseCalls, [{ sid: 'logout_test_sess', cid: 'default', paused: true }]);
  } finally {
    sessionRepository.setAutomationPaused = origSetPaused;
    sessionRegistry.setDisconnected = origSetDisconnected;
    sessionRegistry.persistSession = origPersistSession;
    sessionRegistry.removeSession = origRemoveSession;
  }
});

test('senders.markPendingSystemOutbound matches @lid and phone echoes prior to sock.sendMessage completion', () => {
  const { markPendingSystemOutbound, isPendingSystemOutbound } = require('../services/whatsapp/outbound/senders');
  markPendingSystemOutbound('150491594006619@lid', '554191275414', 15000);

  assert.equal(isPendingSystemOutbound('150491594006619@lid'), true);
  assert.equal(isPendingSystemOutbound('150491594006619:2@lid'), true);
  assert.equal(isPendingSystemOutbound('554191275414@s.whatsapp.net'), true);
  assert.equal(isPendingSystemOutbound('999999999999@lid'), false);
});
