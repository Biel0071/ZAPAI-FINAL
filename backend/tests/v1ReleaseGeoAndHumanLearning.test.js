'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { extractMessageText } = require('../services/whatsapp/inbound/parser');
const customerGeoResolver = require('../services/geo/customerGeoResolver');
const humanLearning = require('../services/humanAttendantLearningService');

test('WhatsApp inbound parser extracts locationMessage and liveLocationMessage coordinates and labels', () => {
  const txt = extractMessageText({
    message: {
      locationMessage: {
        degreesLatitude: -19.768912,
        degreesLongitude: -44.084521,
        name: 'Obra Vereda',
        address: 'Av. José Carlos Costa, 916 - Ribeirão das Neves, MG',
      },
    },
  });
  assert.match(txt, /\[LOCALIZAÇÃO WHATSAPP\]/);
  assert.match(txt, /Obra Vereda/);
  assert.match(txt, /-19\.768912,\s*-44\.084521/);

  const liveTxt = extractMessageText({
    message: {
      liveLocationMessage: {
        degreesLatitude: -19.9191,
        degreesLongitude: -43.9386,
      },
    },
  });
  assert.match(liveTxt, /\[LOCALIZAÇÃO WHATSAPP\]/);
  assert.match(liveTxt, /-19\.919100,\s*-43\.938600/);
});

test('customerGeoResolver parses Google Maps URLs and WhatsApp locations with exact GPS precision (no spread)', async () => {
  const fromAtUrl = customerGeoResolver.extractGpsAndMapsSignals(
    'Segue minha localização: https://www.google.com/maps/place/Vereda/@-19.771234,-44.089876,17z/data=!3m1'
  );
  assert.equal(fromAtUrl.hasCoords, true);
  assert.equal(fromAtUrl.lat, -19.771234);
  assert.equal(fromAtUrl.lng, -44.089876);
  assert.equal(fromAtUrl.source, 'google_maps_gps');

  const fromQueryUrl = customerGeoResolver.extractGpsAndMapsSignals(
    'https://maps.google.com/?q=-19.812345,-43.956789'
  );
  assert.equal(fromQueryUrl.hasCoords, true);
  assert.equal(fromQueryUrl.lat, -19.812345);
  assert.equal(fromQueryUrl.lng, -43.956789);

  const resolvedMaps = await customerGeoResolver.resolveCustomerGeo({
    conversationId: 9001,
    phone: '5531999990000',
    messagesText: 'Pode entregar aqui: https://maps.google.com/?q=-19.812345,-43.956789',
    allowNetwork: false,
  });
  assert.equal(resolvedMaps.precision, 'gps');
  assert.equal(resolvedMaps.source, 'google_maps_gps');
  assert.equal(resolvedMaps.lat, -19.812345);
  assert.equal(resolvedMaps.lng, -43.956789);

  const resolvedWaLoc = await customerGeoResolver.resolveCustomerGeo({
    conversationId: 9002,
    phone: '5531999990000',
    messagesText: '[LOCALIZAÇÃO WHATSAPP] Casa (-19.768912, -44.084521)',
    allowNetwork: false,
  });
  assert.equal(resolvedWaLoc.precision, 'gps');
  assert.equal(resolvedWaLoc.source, 'whatsapp_location');
  assert.equal(resolvedWaLoc.lat, -19.768912);
  assert.equal(resolvedWaLoc.lng, -44.084521);
});

test('humanAttendantLearningService redacts PII, detects multi-day human continuations, and updates prompt idempotently', () => {
  const sanitized = humanLearning.sanitizePii(
    'CPF 123.456.789-00 tel (31) 99999-1234 email cliente@teste.com Rua das Flores, 450'
  );
  assert.doesNotMatch(sanitized, /123\.456\.789-00/);
  assert.doesNotMatch(sanitized, /99999-1234/);
  assert.doesNotMatch(sanitized, /cliente@teste\.com/);
  assert.match(sanitized, /\[CPF\]/);
  assert.match(sanitized, /\[TELEFONE\]/);
  assert.match(sanitized, /\[EMAIL\]/);

  const day1 = '2026-12-01T10:00:00Z';
  const day2 = '2026-12-02T14:30:00Z';
  const report = humanLearning.mineHumanConversationPatterns([
    {
      id: 1,
      messages: [
        { from_me: false, content: 'Bom dia, quanto sai a entrega no meu bairro?', created_at: day1 },
        { from_me: true, content: 'Bom dia! O frete fica entre 7% e 8% e entregamos em 3 a 5 dias úteis.', created_at: '2026-12-01T10:05:00Z' },
        { from_me: false, content: 'Oi, hoje quero fechar aquele orçamento com desconto no PIX', created_at: day2 },
        { from_me: true, content: 'Oi! Continuando seu pedido de ontem: no PIX consigo 5% de desconto e pagamento na entrega.', created_at: '2026-12-02T14:35:00Z' },
      ],
    },
  ]);

  assert.equal(report.conversationsAnalyzed, 1);
  assert.equal(report.totalHumanMessages, 2);
  assert.equal(report.multiDayConversations, 1);
  assert.equal(report.multiDayFollowups, 1);
  assert.ok(report.categoryPlaybooks.some((c) => c.key === 'frete_entrega' || c.key === 'pagamento'));

  const block1 = humanLearning.buildHumanPlaybookBlock(report, { storeName: 'Depósito Vista Alegre', attendantName: 'Camila' });
  const merged1 = humanLearning.upsertDelimitedBlock('Identidade base da loja.', block1);
  const block2 = humanLearning.buildHumanPlaybookBlock({ ...report, totalHumanMessages: 999 }, { storeName: 'Depósito Vista Alegre', attendantName: 'Camila' });
  const merged2 = humanLearning.upsertDelimitedBlock(merged1, block2);

  assert.match(merged2, /Identidade base da loja\./);
  assert.match(merged2, /999 respostas humanas/);
  assert.equal(merged2.split(humanLearning.HUMAN_LEARNING_START).length - 1, 1);
});
