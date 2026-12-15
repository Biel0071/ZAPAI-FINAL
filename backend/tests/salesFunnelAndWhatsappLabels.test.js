'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const salesFunnel = require('../services/salesFunnel');
const labelsSync = require('../services/whatsapp/labelsSync');

test('Canonical Sales Funnel: normalizes all legacy stages cleanly', () => {
  assert.equal(salesFunnel.normalizeFunnelStage('Lead_Quente'), 'ready_to_buy');
  assert.equal(salesFunnel.normalizeFunnelStage('fechamento'), 'ready_to_buy');
  assert.equal(salesFunnel.normalizeFunnelStage('negociacao'), 'negotiation');
  assert.equal(salesFunnel.normalizeFunnelStage('agendado'), 'negotiation');
  assert.equal(salesFunnel.normalizeFunnelStage('aguardando_pix'), 'aguarda_pix');
  assert.equal(salesFunnel.normalizeFunnelStage('closed'), 'pago');
  assert.equal(salesFunnel.normalizeFunnelStage('won'), 'pago');
  assert.equal(salesFunnel.normalizeFunnelStage('cancelado'), 'lost');
});

test('Canonical Sales Funnel: advances monotonically across inbound customer, AI outbound, and human outbound replies', () => {
  let stage = 'new_lead';

  // 1. Customer greets -> Em Atendimento (interested)
  stage = salesFunnel.getNextFunnelStage(stage, { intent: 'question', lead_temperature: 'warm' }, 'Boa tarde', { direction: 'inbound' });
  assert.equal(stage, 'interested');

  // 2. AI or human sends quote -> Orçamento Enviado (price_sent)
  stage = salesFunnel.getNextFunnelStage(stage, {}, '100x Cimento fica R$ 2.190,00. Subtotal: R$ 2.190,00.', { direction: 'outbound' });
  assert.equal(stage, 'price_sent');

  // 3. Customer asks about freight/scheduling -> Em Negociação (negotiation)
  stage = salesFunnel.getNextFunnelStage(stage, { intent: 'objection', lead_temperature: 'warm' }, 'Como fica o frete e prazo de entrega?', { direction: 'inbound' });
  assert.equal(stage, 'negotiation');

  // 4. Generic follow-up must NEVER regress backward to new_lead or interested
  const nonRegressed = salesFunnel.getNextFunnelStage(stage, { intent: 'question', lead_temperature: 'cold' }, 'Certo', { direction: 'inbound' });
  assert.equal(nonRegressed, 'negotiation');

  // 5. Human sends delivery form -> Dados / Fechamento (ready_to_buy)
  stage = salesFunnel.getNextFunnelStage(stage, {}, 'Pode passar os Dados para entrega: Endereço Completo e CPF', { direction: 'outbound' });
  assert.equal(stage, 'ready_to_buy');

  // 6. Human offers PIX -> Aguardando Pagamento (aguarda_pix)
  stage = salesFunnel.getNextFunnelStage(stage, {}, 'Posso gerar PIX agora para fecharmos?', { direction: 'outbound' });
  assert.equal(stage, 'aguarda_pix');

  // 7. Customer sends payment proof or human confirms dispatch -> Pago / Fechado (pago)
  stage = salesFunnel.getNextFunnelStage(stage, {}, 'Já paguei, segue o comprovante', { direction: 'inbound' });
  assert.equal(stage, 'pago');
});

test('Tag hygiene: replaces superseded stage/temperature tags, strips noise tokens, preserves business/custom tags', () => {
  const dirty = [
    'educate', 'cold', 'question', 'information', 'send_price', 'price_request',
    'out_of_context', 'algo-02', 'new_lead', 'price_sent', 'ficha_gerada', 'cliente_vip',
  ];
  const clean = salesFunnel.mergeCanonicalLeadTags(dirty, {
    funnelStage: 'ready_to_buy',
    temperature: 'hot',
    extraTags: ['aguarda_pix'],
  });

  assert.ok(!clean.includes('educate'));
  assert.ok(!clean.includes('question'));
  assert.ok(!clean.includes('information'));
  assert.ok(!clean.includes('out_of_context'));
  assert.ok(!clean.includes('cold'));
  assert.ok(!clean.includes('new_lead'));
  assert.ok(!clean.includes('price_sent'));
  assert.ok(clean.includes('ready_to_buy'));
  assert.ok(clean.includes('quente'));
  assert.ok(clean.includes('ficha_gerada'));
  assert.ok(clean.includes('cliente_vip'));
});

test('Bidirectional WhatsApp Business Label sync swaps only funnel-mapped labels and preserves custom labels', async () => {
  const waLabels = [
    { id: '1', name: 'NOVO CLIENTE', deleted: false },
    { id: '9', name: 'Orçamento', deleted: false },
    { id: '10', name: 'Dados para Entrega', deleted: false },
    { id: '11', name: 'Aguardando Pagamento', deleted: false },
    { id: '4', name: 'PAGO', deleted: false },
    { id: '6', name: 'Favoritos', deleted: false },
  ];

  // Phone -> Funnel stage mapping
  assert.equal(salesFunnel.mapWhatsAppLabelToFunnelStage('Orçamento'), 'price_sent');
  assert.equal(salesFunnel.mapWhatsAppLabelToFunnelStage('Dados para Entrega'), 'ready_to_buy');
  assert.equal(salesFunnel.mapWhatsAppLabelToFunnelStage('Aguardando Pagamento'), 'aguarda_pix');
  assert.equal(salesFunnel.mapWhatsAppLabelToFunnelStage('PAGO'), 'pago');
  assert.equal(salesFunnel.mapWhatsAppLabelToFunnelStage('Favoritos'), null);

  // Funnel -> WhatsApp sock label swap
  const ops = [];
  const res = await labelsSync.syncFunnelStageToWhatsAppLabel(
    {
      companyId: 'tenant-1',
      sessionId: 'main',
      phone: '5531999990001',
      funnelStage: 'aguarda_pix',
    },
    {
      query: async () => ({ rows: waLabels }),
      sock: {
        addChatLabel: async (jid, id) => ops.push({ op: 'add', jid, id }),
        removeChatLabel: async (jid, id) => ops.push({ op: 'remove', jid, id }),
      },
    }
  );

  assert.equal(res.synced, true);
  assert.equal(res.targetLabel, 'Aguardando Pagamento');
  assert.ok(ops.some((o) => o.op === 'add' && o.id === '11'));
  // Must remove previous funnel-mapped labels (1, 9, 10, 4) but NEVER Favoritos (6)
  assert.ok(ops.some((o) => o.op === 'remove' && o.id === '9'));
  assert.ok(!ops.some((o) => o.op === 'remove' && o.id === '6'));
});

test('compileSystemPrompt injects WhatsApp Business labels and stage-specific conversion guidance', () => {
  const aiService = require('../services/ai.service');
  const prompt = aiService.compileSystemPrompt(
    { name: 'Camila', role: 'Vendedora' },
    { id: 'store_1', name: 'Depósito Vista Alegre', aiConfig: { memorySettings: { enabled: false } } },
    {
      phone: '5531999990001',
      funnelStage: 'price_sent',
      whatsappLabels: ['Orçamento', 'Favoritos'],
      history: [{ role: 'user', content: 'Quero 100 cimentos' }],
    }
  );

  assert.match(prompt, /Etiquetas WhatsApp: Orçamento, Favoritos/);
  assert.match(prompt, /Funil: Orçamento Enviado/);
});
