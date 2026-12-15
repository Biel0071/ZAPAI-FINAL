'use strict';

/**
 * Canonical ZAI Sales & Attendance Funnel Engine + WhatsApp Label Mapper.
 *
 * Keeps funnel stages normalized across AI replies, human replies, inbound
 * WhatsApp messages, Kanban UI, Campaign segmentation, and WhatsApp Business
 * labels (`whatsapp_labels`).
 */

const STAGES = {
  NEW_LEAD: 'new_lead',
  INTERESTED: 'interested',
  PRICE_SENT: 'price_sent',
  NEGOTIATION: 'negotiation',
  READY_TO_BUY: 'ready_to_buy',
  AGUARDA_PIX: 'aguarda_pix',
  PAGO: 'pago',
  SUPORTE: 'suporte',
  INTERVENCAO_HUMANA: 'intervencao_humana',
  LOST: 'lost',
  // Legacy aliases kept on STAGES so old destructured references never break
  CLOSED: 'pago',
};

const CANONICAL_FUNNEL_PIPELINE = [
  {
    id: 'new_lead',
    order: 1,
    label: 'Novo Lead',
    waAliases: ['novo cliente', 'novo lead', 'chegou'],
    aiHint: 'Acolher, entender rapidamente o produto/serviço desejado e iniciar qualificação.',
  },
  {
    id: 'interested',
    order: 2,
    label: 'Em Atendimento',
    waAliases: ['interessado', 'em atendimento', 'qualificacao'],
    aiHint: 'Tirar dúvidas técnicas do produto/serviço e conduzir para orçamento com quantidades.',
  },
  {
    id: 'price_sent',
    order: 3,
    label: 'Orçamento Enviado',
    waAliases: ['orcamento', 'orcamento enviado', 'cotacao', 'preco enviado'],
    aiHint: 'Orçamento já enviado — confirmar itens, frete ou retirada para avançar ao fechamento.',
  },
  {
    id: 'negotiation',
    order: 4,
    label: 'Em Negociação',
    waAliases: ['agendando', 'negociacao', 'agendado', 'em negociacao'],
    aiHint: 'Superar objeções de preço, prazo ou frete e conduzir para confirmação do pedido.',
  },
  {
    id: 'ready_to_buy',
    order: 5,
    label: 'Dados / Fechamento',
    waAliases: ['dados para entrega', 'fechamento', 'pronto para comprar', 'ficha gerada', 'lead quente'],
    aiHint: 'Cliente em fechamento — confirmar endereço completo, prazo e forma de pagamento.',
  },
  {
    id: 'aguarda_pix',
    order: 6,
    label: 'Aguardando Pagamento',
    waAliases: ['aguardando pagamento', 'aguarda pix', 'pix'],
    aiHint: 'Pedido fechado aguardando pagamento/PIX — facilitar pagamento ou envio de comprovante sem reiniciar cotação.',
  },
  {
    id: 'pago',
    order: 7,
    label: 'Pago / Fechado',
    waAliases: ['pago', 'fechado', 'venda fechada', 'concluido'],
    aiHint: 'Venda já paga/confirmada — foco em pós-venda, expedição, rastreio e satisfação.',
  },
  {
    id: 'suporte',
    order: 0,
    label: 'Suporte / Pós-Venda',
    waAliases: ['suporte', 'atraso', 'reclamacao'],
    aiHint: 'Resolver pendência de entrega ou pós-venda com agilidade e empatia.',
  },
  {
    id: 'intervencao_humana',
    order: 0,
    label: 'Atenção Humana',
    waAliases: ['intervencao', 'precisa humano', 'atencao humana'],
    aiHint: 'Aguardando verificação da equipe humana no balcão.',
  },
  {
    id: 'lost',
    order: 0,
    label: 'Cancelado / Perdido',
    waAliases: ['cancelado', 'perdido', 'nao quer mais'],
    aiHint: 'Lead cancelado ou perdido — reativar apenas com oferta/abordagem gentil.',
  },
];

const PIPELINE_BY_ID = new Map(CANONICAL_FUNNEL_PIPELINE.map((item) => [item.id, item]));

const LEGACY_STAGE_MAP = {
  new_lead: 'new_lead',
  lead: 'new_lead',
  novo_lead: 'new_lead',
  interested: 'interested',
  first_contact: 'interested',
  qualifying: 'interested',
  qualificacao: 'interested',
  atendimento: 'interested',
  price_sent: 'price_sent',
  orcamento: 'price_sent',
  negotiation: 'negotiation',
  negociacao: 'negotiation',
  em_negociacao: 'negotiation',
  agendado: 'negotiation',
  agendando: 'negotiation',
  ready_to_buy: 'ready_to_buy',
  fechamento: 'ready_to_buy',
  lead_quente: 'ready_to_buy',
  dados_entrega: 'ready_to_buy',
  ficha_gerada: 'ready_to_buy',
  aguarda_pix: 'aguarda_pix',
  aguardando_pix: 'aguarda_pix',
  aguardando_pagamento: 'aguarda_pix',
  payment_pending: 'aguarda_pix',
  pago: 'pago',
  paid: 'pago',
  closed: 'pago',
  closed_won: 'pago',
  won: 'pago',
  concluido: 'pago',
  finalizado: 'pago',
  suporte: 'suporte',
  intervencao_humana: 'intervencao_humana',
  precisa_humano: 'intervencao_humana',
  lost: 'lost',
  cancelado: 'lost',
  perdido: 'lost',
};

const PRESERVED_MILESTONE_TAGS = new Set([
  'ficha_gerada',
  'atendimento_finalizado',
]);

const ALL_STAGE_TAG_NAMES = new Set(
  [
    ...Object.keys(LEGACY_STAGE_MAP),
    ...CANONICAL_FUNNEL_PIPELINE.map((s) => s.id),
    'novo_cliente',
    'atendimento_iniciado',
  ].filter((t) => !PRESERVED_MILESTONE_TAGS.has(t))
);

const TEMPERATURE_TAG_NAMES = new Set(['cold', 'warm', 'hot', 'urgent', 'frio', 'morno', 'quente', 'urgente']);

const INTERNAL_NOISE_TAGS = new Set([
  'educate',
  'information',
  'question',
  'send_price',
  'price_request',
  'out_of_context',
  'handover_human',
  'close_sale',
  'purchase_intent',
  'objection',
  'answer_question',
  'follow_up',
  'algo-01',
  'algo-02',
  'algo-03',
  'algo-04',
  'algo-05',
]);

function normalizeText(value = '') {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeFunnelStage(rawStage = STAGES.NEW_LEAD) {
  const key = normalizeText(rawStage).replace(/\s+/g, '_');
  if (!key) return STAGES.NEW_LEAD;
  return LEGACY_STAGE_MAP[key] || STAGES.NEW_LEAD;
}

function getStageOrder(stageId) {
  return PIPELINE_BY_ID.get(normalizeFunnelStage(stageId))?.order || 0;
}

function getFunnelStageLabel(stageId) {
  const norm = normalizeFunnelStage(stageId);
  return PIPELINE_BY_ID.get(norm)?.label || 'Novo Lead';
}

function getFunnelStagePromptHint(stageId) {
  const norm = normalizeFunnelStage(stageId);
  return PIPELINE_BY_ID.get(norm)?.aiHint || '';
}

function normalizeTemperatureTag(rawTemp = '') {
  const t = normalizeText(rawTemp);
  if (t === 'hot' || t === 'quente' || t === 'ready_to_buy') return 'quente';
  if (t === 'warm' || t === 'morno') return 'morno';
  if (t === 'cold' || t === 'frio') return 'frio';
  if (t === 'urgent' || t === 'urgente') return 'urgente';
  return null;
}

/**
 * Advances funnel stage monotonically across inbound customer messages,
 * AI replies, and human replies.
 */
function getNextFunnelStage(currentStage = STAGES.NEW_LEAD, leadAnalysis = {}, message = '', options = {}) {
  const currentNorm = normalizeFunnelStage(currentStage);
  const currentOrder = getStageOrder(currentNorm);
  const direction = options?.direction === 'outbound' ? 'outbound' : 'inbound';
  const catalogPricing = options?.catalogPricing || null;
  const intent = leadAnalysis.intent || 'information';
  const temperature = leadAnalysis.lead_temperature || 'cold';
  const normMsg = normalizeText(message);

  // Explicit terminal / side transitions
  if (
    direction === 'inbound' &&
    (/\b(desisti|cancelar|cancela meu pedido|nao quero mais|deixa pra la)\b/.test(normMsg) || intent === 'cancellation')
  ) {
    return STAGES.LOST;
  }

  if (
    direction === 'inbound' &&
    (intent === 'delivery_issue' || temperature === 'urgent' || /\b(nao foi entregue|atrasou|nao chegou|cade meu pedido|estraviado)\b/.test(normMsg))
  ) {
    return STAGES.SUPORTE;
  }

  let candidate = currentNorm;

  if (direction === 'outbound') {
    if (
      /\b(pagamento confirmado|pix confirmado|comprovante confirmado|pedido confirmado|encomenda.*caminho|saiu para entrega|liberado rastreio|rastreamento)\b/.test(normMsg)
    ) {
      candidate = STAGES.PAGO;
    } else if (
      /\b(posso gerar pix|gerar pix|chave pix|aguardando pagamento|link de pagamento|codigo pix|copia e cola)\b/.test(normMsg)
    ) {
      candidate = STAGES.AGUARDA_PIX;
    } else if (
      /\b(dados para entrega|ficha de pedido|ficha cadastral|endereco completo|nome completo.*cpf|qual o seu cep|qual seu endereco)\b/.test(normMsg)
    ) {
      candidate = STAGES.READY_TO_BUY;
    } else if (
      /\b(agendado para|fica agendado|previsao de entrega|rota de entrega)\b/.test(normMsg)
    ) {
      candidate = STAGES.NEGOTIATION;
    } else if (
      Boolean(catalogPricing?.matchedItems?.length > 0 && catalogPricing?.matchedItems?.some((m) => m.hasExplicitQuantity)) ||
      /(?:\br\$\s*\d|subtotal|total com frete|orcamento|milheiro)/.test(String(message || '').toLowerCase())
    ) {
      candidate = STAGES.PRICE_SENT;
    } else if (currentNorm === STAGES.NEW_LEAD && normMsg.length > 0) {
      candidate = STAGES.INTERESTED;
    }
  } else {
    // Inbound customer message signals
    if (
      intent === 'payment_confirmed' ||
      /\b(ja paguei|fiz o pix|mandei o pix|segue o comprovante|comprovante|ta pago|ja transferi)\b/.test(normMsg)
    ) {
      candidate = STAGES.PAGO;
    } else if (
      /\b(manda o pix|qual o pix|chave pix|quero pagar|como pagar|link do cartao|posso pagar no pix)\b/.test(normMsg)
    ) {
      candidate = STAGES.AGUARDA_PIX;
    } else if (
      temperature === 'ready_to_buy' ||
      intent === 'purchase_intent' ||
      /\b(fechado|pode fechar|vou levar|confirmado|quero fechar|fazer pedido)\b/.test(normMsg) ||
      /\b\d{5}-?\d{3}\b/.test(String(message || ''))
    ) {
      candidate = STAGES.READY_TO_BUY;
    } else if (
      intent === 'scheduled_order' ||
      intent === 'objection' ||
      /\b(agendar|agendamento|parcela|desconto|frete|entrega|prazo|retirada)\b/.test(normMsg)
    ) {
      candidate = STAGES.NEGOTIATION;
    } else if (
      intent === 'price_request' ||
      /\b(quanto|preco|valor|orcamento|cotacao|cimento|tijolo|areia|brita|telha|churrasqueira|bloco)\b/.test(normMsg)
    ) {
      candidate = STAGES.PRICE_SENT;
    } else if (temperature === 'warm' || intent === 'question' || currentNorm === STAGES.NEW_LEAD) {
      candidate = STAGES.INTERESTED;
    }
  }

  // Monotonic guard: do not move backward along active conversion stages (1..7)
  const candidateOrder = getStageOrder(candidate);
  if (currentOrder > 0 && candidateOrder > 0 && candidateOrder < currentOrder) {
    return currentNorm;
  }

  return candidate;
}

function cleanNoiseAndStageTags(rawTags = []) {
  const out = [];
  const seen = new Set();
  for (const tag of Array.isArray(rawTags) ? rawTags : []) {
    const clean = String(tag || '').trim();
    if (!clean) continue;
    const normKey = normalizeText(clean).replace(/\s+/g, '_');
    if (!normKey) continue;
    if (INTERNAL_NOISE_TAGS.has(normKey)) continue;
    if (ALL_STAGE_TAG_NAMES.has(normKey)) continue;
    if (TEMPERATURE_TAG_NAMES.has(normKey)) continue;
    if (seen.has(normKey)) continue;
    seen.add(normKey);
    out.push(clean);
  }
  return out;
}

function mergeCanonicalLeadTags(
  existingTags = [],
  { funnelStage = STAGES.NEW_LEAD, temperature = null, extraTags = [], removeTags = [] } = {}
) {
  const removeSet = new Set((Array.isArray(removeTags) ? removeTags : []).map((t) => normalizeText(t).replace(/\s+/g, '_')));
  const preserved = cleanNoiseAndStageTags(existingTags).filter(
    (t) => !removeSet.has(normalizeText(t).replace(/\s+/g, '_'))
  );
  const canonicalStage = normalizeFunnelStage(funnelStage);
  const tempTag = normalizeTemperatureTag(temperature);

  const result = [...preserved];
  const addUnique = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const norm = normalizeText(clean).replace(/\s+/g, '_');
    if (!norm || removeSet.has(norm) || INTERNAL_NOISE_TAGS.has(norm)) return;
    if (!result.some((existing) => normalizeText(existing).replace(/\s+/g, '_') === norm)) {
      result.push(clean);
    }
  };

  addUnique(canonicalStage);
  if (tempTag) addUnique(tempTag);

  for (const extra of Array.isArray(extraTags) ? extraTags : []) {
    const norm = normalizeText(extra).replace(/\s+/g, '_');
    if (ALL_STAGE_TAG_NAMES.has(norm) && norm !== canonicalStage) continue;
    if (TEMPERATURE_TAG_NAMES.has(norm) && tempTag && norm !== tempTag) continue;
    addUnique(extra);
  }

  return result;
}

function buildLeadTags(leadAnalysis = {}, funnelStage = STAGES.NEW_LEAD) {
  return mergeCanonicalLeadTags([], {
    funnelStage,
    temperature: leadAnalysis?.lead_temperature || null,
  });
}

function mapWhatsAppLabelToFunnelStage(labelName = '') {
  const norm = normalizeText(labelName);
  if (!norm) return null;
  for (const stage of CANONICAL_FUNNEL_PIPELINE) {
    if (stage.waAliases.some((alias) => norm === alias || norm.includes(alias))) {
      return stage.id;
    }
  }
  return null;
}

function resolveWhatsAppLabelForFunnelStage(funnelStage = '', availableLabels = []) {
  const canonical = normalizeFunnelStage(funnelStage);
  const stageMeta = PIPELINE_BY_ID.get(canonical);
  if (!stageMeta || !Array.isArray(availableLabels) || availableLabels.length === 0) return null;

  for (const alias of stageMeta.waAliases) {
    const exact = availableLabels.find(
      (lbl) => !lbl.deleted && normalizeText(lbl.name) === alias
    );
    if (exact) return exact;
  }
  for (const alias of stageMeta.waAliases) {
    const partial = availableLabels.find(
      (lbl) => !lbl.deleted && normalizeText(lbl.name).includes(alias)
    );
    if (partial) return partial;
  }
  return null;
}

function getAllFunnelMappedLabelIds(availableLabels = []) {
  return (Array.isArray(availableLabels) ? availableLabels : [])
    .filter((lbl) => !lbl.deleted && Boolean(mapWhatsAppLabelToFunnelStage(lbl.name)))
    .map((lbl) => String(lbl.id));
}

module.exports = {
  FUNNEL_STAGES: STAGES,
  CANONICAL_FUNNEL_PIPELINE,
  normalizeFunnelStage,
  getFunnelStageLabel,
  getFunnelStagePromptHint,
  getStageOrder,
  getNextFunnelStage,
  buildLeadTags,
  mergeCanonicalLeadTags,
  mapWhatsAppLabelToFunnelStage,
  resolveWhatsAppLabelForFunnelStage,
  getAllFunnelMappedLabelIds,
};
