'use strict';

/**
 * QuickReplyCapability — Universal Store & Niche Reusable Knowledge Engine
 *
 * Converts Quick Replies (Text, Image, Audio, Video, Document, Sequential Flows)
 * from any store and any business niche into dynamic, store-isolated AI memory:
 * - Dynamic token + stem semantic retrieval (no hardcoded industry keywords)
 * - Strict multi-store / session isolation
 * - Extracts product + price entries as a secondary fallback when an item
 *   hasn't been registered in the main `products` table yet
 * - Preserves compatible exports (`searchQuickReplies`, `findBestMatchForContext`,
 *   `formatCapabilitiesForPrompt`, `buildCoupledQuickReplyMemory`)
 */

const quickReplyService = require('./quickReplyService');

const PT_STOPWORDS = new Set([
  'para', 'como', 'qual', 'quais', 'quanto', 'custa', 'fica', 'tem', 'voce', 'voces',
  'aqui', 'isso', 'essa', 'esse', 'esta', 'este', 'quero', 'queria', 'gostaria',
  'preciso', 'pode', 'poderia', 'sobre', 'mais', 'menos', 'com', 'sem', 'dos', 'das',
  'uma', 'uns', 'umas', 'pelo', 'pela', 'muito', 'tudo', 'ola', 'bom', 'boa', 'dia',
  'tarde', 'noite', 'por', 'favor', 'tambem', 'ainda', 'onde', 'quando', 'valor', 'preco',
]);

function normalize(str = '') {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['"´`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function singularizeToken(tok = '') {
  if (tok.endsWith('oes')) return tok.slice(0, -3) + 'ao';
  if (tok.endsWith('ais')) return tok.slice(0, -3) + 'al';
  if (tok.endsWith('eis')) return tok.slice(0, -3) + 'el';
  if (tok.endsWith('s') && tok.length > 3 && !tok.endsWith('ss')) return tok.slice(0, -1);
  return tok;
}

function extractSearchTokens(text = '') {
  const norm = normalize(text).replace(/[^a-z0-9\s]/g, ' ');
  return Array.from(
    new Set(
      norm
        .split(/\s+/)
        .map((t) => singularizeToken(t.trim()))
        .filter((t) => t.length >= 3 && !PT_STOPWORDS.has(t))
    )
  );
}

/**
 * Isolates Quick Replies to the resolved store/session while allowing shared
 * company-wide quick replies (where storeId & sessionId are unset).
 */
function filterQuickRepliesForStore(all = [], { companyId = 'default', storeId = null, sessionId = null } = {}) {
  const cleanCompany = String(companyId || 'default').trim();
  const cleanStore = storeId ? String(storeId).trim() : null;
  const cleanSession = sessionId && !String(sessionId).startsWith('sandbox:') ? String(sessionId).trim() : null;

  return (Array.isArray(all) ? all : []).filter((qr) => {
    if (!qr) return false;
    const qrCompany = String(qr.companyId || qr.company_id || 'default').trim();
    if (cleanCompany && cleanCompany !== 'default' && qrCompany !== cleanCompany && qrCompany !== 'default') {
      return false;
    }
    const qrStore = qr.storeId ? String(qr.storeId).trim() : null;
    const qrSession = qr.sessionId ? String(qr.sessionId).trim() : null;

    if (cleanStore && qrStore && qrStore !== cleanStore) return false;
    if (cleanSession && !cleanStore && qrSession && qrSession !== cleanSession) return false;
    return true;
  });
}

function extractAvailableMediaTypes(qr = {}) {
  const items = Array.isArray(qr.items) && qr.items.length > 0 ? qr.items : (Array.isArray(qr.steps) ? qr.steps : []);
  const types = new Set(items.map((i) => String(i?.type || 'text').toLowerCase()).filter(Boolean));
  if (qr.mediaUrl || qr.fileUrl) {
    types.add(String(qr.mediaType || 'image').toLowerCase());
  }
  return Array.from(types);
}

function scoreQuickReplyRelevance(qr, { queryTokens = [], productTokens = [], normProduct = '', normIntent = '', normMediaType = '', companyId = 'default' } = {}) {
  let score = 0;
  const title = normalize(qr.title || qr.label || qr.shortcut || '');
  const titleWords = extractSearchTokens(title);
  const items = Array.isArray(qr.items) && qr.items.length > 0 ? qr.items : (Array.isArray(qr.steps) ? qr.steps : []);
  const itemsText = items
    .map((i) => `${i?.type === 'text' ? (i.value || i.content || i.text || '') : ''} ${i?.caption || ''}`)
    .join(' ');
  const content = normalize(`${qr.content || qr.text || ''} ${itemsText}`);
  const category = normalize(qr.category || '');
  const tags = (Array.isArray(qr.tags) ? qr.tags : []).map(normalize);
  const aiMemory = normalize(qr.aiMemory || '');
  const availableTypes = extractAvailableMediaTypes(qr);
  const availableSet = new Set(availableTypes);

  if (companyId && companyId !== 'default' && qr.companyId === companyId) {
    score += 30;
  }

  // Exact or stem match on explicit product phrase
  if (normProduct) {
    if (title.includes(normProduct)) score += 45;
    if (tags.some((t) => t.includes(normProduct))) score += 35;
    if (aiMemory.includes(normProduct)) score += 30;
    if (content.includes(normProduct)) score += 20;
  }

  // Generic token & prefix-stem match across ANY niche (e.g. betoneir <-> betoneira, vestid <-> vestido)
  const combinedTokens = Array.from(new Set([...productTokens, ...queryTokens]));
  for (const tok of combinedTokens) {
    const stem = tok.length >= 5 ? tok.slice(0, 5) : tok;
    const inTitle = title.includes(tok) || titleWords.some((tw) => tw.startsWith(stem) || tok.startsWith(tw));
    const inTags = tags.some((t) => t.includes(tok) || (stem.length >= 4 && t.includes(stem)));
    const inMemory = aiMemory.includes(tok) || (stem.length >= 5 && aiMemory.includes(stem));
    const inContent = content.includes(tok) || (stem.length >= 5 && content.includes(stem));

    if (inTitle) score += 26;
    if (inTags) score += 20;
    if (inMemory) score += 16;
    if (inContent) score += 10;
  }

  // Generic intent match
  if (normIntent) {
    if ((normIntent.includes('foto') || normIntent.includes('imagem') || normIntent.includes('image')) && availableSet.has('image')) score += 22;
    if ((normIntent.includes('audio') || normIntent.includes('voz')) && availableSet.has('audio')) score += 22;
    if ((normIntent.includes('video')) && availableSet.has('video')) score += 22;
    if ((normIntent.includes('preco') || normIntent.includes('valor')) && (category.includes('preco') || title.includes('preco') || /r\$\s*\d/.test(content))) score += 16;
    if ((normIntent.includes('entrega') || normIntent.includes('frete')) && (category.includes('entrega') || title.includes('entrega') || content.includes('frete'))) score += 18;
    if ((normIntent.includes('pagamento') || normIntent.includes('pix')) && (title.includes('pix') || content.includes('pix') || content.includes('cartao'))) score += 18;
    if ((normIntent.includes('fechamento')) && (title.includes('dados') || title.includes('entrega') || content.includes('cpf'))) score += 20;
  }

  // Requested media bonus/penalty
  if (normMediaType) {
    if (availableSet.has(normMediaType)) score += 55;
    else score -= 45;
  }

  if (qr.favorite) score += 3;
  if (qr.usageCount) score += Math.min(5, Math.floor(qr.usageCount / 5));

  return { quickReply: qr, score, availableTypes };
}

/**
 * Busca respostas rápidas com score de relevância dinâmico e agnóstico a nicho.
 */
async function searchQuickReplies({
  query = '',
  intent = '',
  product = '',
  mediaType = '',
  companyId = 'default',
  storeId = null,
  sessionId = null,
  quickReplies = null,
} = {}) {
  const rawList = Array.isArray(quickReplies)
    ? quickReplies
    : await quickReplyService.listQuickReplies({ companyId });
  const scoped = filterQuickRepliesForStore(rawList, { companyId, storeId, sessionId });

  const normProduct = normalize(product);
  const queryTokens = extractSearchTokens(query);
  const productTokens = extractSearchTokens(normProduct);
  const normIntent = normalize(intent);
  const normMediaType = normalize(mediaType);

  return scoped
    .map((qr) =>
      scoreQuickReplyRelevance(qr, {
        queryTokens,
        productTokens,
        normProduct,
        normIntent,
        normMediaType,
        companyId,
      })
    )
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}

function detectRequestedMediaAndIntent(normMessage = '', intent = '') {
  let requestedMediaType = null;
  if (/\b(foto|fotos|imagem|imagens|ver\s+(?:o\s+)?(?:modelo|produto))\b/.test(normMessage)) {
    requestedMediaType = 'image';
  } else if (/\b(audio|audios|voz|ouvir|manda\s+audio)\b/.test(normMessage)) {
    requestedMediaType = 'audio';
  } else if (/\b(video|videos)\b/.test(normMessage)) {
    requestedMediaType = 'video';
  } else if (/\b(catalogo|tabela\s+de\s+precos|pdf|ficha\s+tecnica)\b/.test(normMessage)) {
    requestedMediaType = 'document';
  }

  let detectedIntent = intent || '';
  if (!detectedIntent) {
    if (/\b(fechar|comprar|dados\s+entrega|ficha|pode\s+agendar)\b/.test(normMessage)) detectedIntent = 'fechamento';
    else if (/\b(entrega|entregam|frete|retirar|retirada)\b/.test(normMessage)) detectedIntent = 'entrega';
    else if (/\b(pix|cartao|parcela|pagamento|pagar|sinal)\b/.test(normMessage)) detectedIntent = 'pagamento';
    else if (/\b(garantia|defeito|troca|devolucao)\b/.test(normMessage)) detectedIntent = 'garantia';
    else if (requestedMediaType) detectedIntent = requestedMediaType;
  }

  return { requestedMediaType, detectedIntent };
}

function toCapabilityObject(entry, requestedMediaType = null) {
  const qr = entry.quickReply;
  const items = Array.isArray(qr.items) && qr.items.length > 0 ? qr.items : (Array.isArray(qr.steps) ? qr.steps : []);
  let selectedMediaItem = null;
  if (requestedMediaType) {
    selectedMediaItem = items.find((i) => String(i?.type || '').toLowerCase() === requestedMediaType) || null;
  }
  if (!selectedMediaItem) {
    selectedMediaItem = items.find((i) => ['image', 'audio', 'video', 'document'].includes(String(i?.type || '').toLowerCase())) || null;
  }
  if (!selectedMediaItem && (qr.mediaUrl || qr.fileUrl)) {
    selectedMediaItem = {
      type: qr.mediaType || 'image',
      value: qr.mediaUrl || qr.fileUrl,
      caption: qr.text || '',
      filename: qr.filename || qr.fileName,
    };
  }

  return {
    id: qr.id,
    title: qr.title || qr.label,
    category: qr.category || 'GERAL',
    content: qr.content || qr.text || '',
    aiMemory: qr.aiMemory || '',
    score: entry.score,
    availableTypes: entry.availableTypes,
    requestedMediaType,
    selectedMediaItem,
    allItems: items,
    quickReply: qr,
  };
}

/**
 * Seleciona até `limit` Respostas Rápidas relevantes para o contexto atual (qualquer loja/nicho).
 */
async function findRelevantQuickRepliesForContext({
  message = '',
  history = [],
  intent = '',
  product = '',
  companyId = 'default',
  storeId = null,
  sessionId = null,
  quickReplies = null,
  limit = 5,
} = {}) {
  const normMessage = normalize(message);
  const { requestedMediaType, detectedIntent } = detectRequestedMediaAndIntent(normMessage, intent);
  const hasExplicitAudioRequest = /\b(audio|audios|voz|ouvir|grava)\b/.test(normMessage);

  const filterEligible = (results = []) => {
    const minThreshold = 25;
    const out = [];
    for (const res of results) {
      if (res.score < minThreshold) continue;
      const isAudioOnly = res.availableTypes?.includes('audio') && res.availableTypes?.length === 1 && !res.quickReply?.content?.trim();
      if (isAudioOnly && !hasExplicitAudioRequest) continue;
      out.push(toCapabilityObject(res, requestedMediaType));
      if (out.length >= limit) break;
    }
    return out;
  };

  // Prioritize the explicit product/topic in the current message before consulting prior turns
  const currentResults = await searchQuickReplies({
    query: message,
    intent: detectedIntent,
    product,
    mediaType: requestedMediaType || '',
    companyId,
    storeId,
    sessionId,
    quickReplies,
  });
  let eligible = filterEligible(currentResults);

  // Only enrich with prior user turns when current turn is ambiguous/short and yielded no match
  if (eligible.length === 0 && Array.isArray(history) && normMessage.length < 25) {
    const historyUserTail = history
      .filter((h) => h && h.role !== 'assistant' && h.from !== 'agent' && h.from !== 'bot' && !h.fromMe && !h.from_me)
      .slice(-2)
      .map((h) => String(h.content || h.text || ''))
      .join(' ')
      .trim();

    if (historyUserTail) {
      const enrichedResults = await searchQuickReplies({
        query: `${message} ${historyUserTail}`.trim(),
        intent: detectedIntent,
        product,
        mediaType: requestedMediaType || '',
        companyId,
        storeId,
        sessionId,
        quickReplies,
      });
      eligible = filterEligible(enrichedResults);
    }
  }

  return {
    bestMatch: eligible[0] || null,
    relevantMatches: eligible,
  };
}

/**
 * Compatibilidade retroativa: retorna o melhor match único.
 */
async function findBestMatchForContext(params = {}) {
  const { bestMatch } = await findRelevantQuickRepliesForContext({ ...params, limit: 1 });
  return bestMatch;
}

/**
 * Extracts structured catalog candidates from Quick Replies (`title` + `R$ valor`)
 * as secondary fallback knowledge for items not yet registered in `products`.
 */
function extractCatalogEntriesFromQuickReplies(quickReplies = [], { storeId = null, sessionId = null, companyId = 'default' } = {}) {
  const scoped = filterQuickRepliesForStore(quickReplies, { companyId, storeId, sessionId });
  const entries = [];
  const byNormName = new Map();

  const parseBrlNumber = (rawNum = '') => {
    let clean = String(rawNum || '');
    if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(clean)) {
      clean = clean.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+,\d{1,2}$/.test(clean)) {
      clean = clean.replace(',', '.');
    }
    const val = Number(clean);
    return Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : 0;
  };

  for (const qr of scoped) {
    const title = String(qr.title || qr.label || '').trim();
    const normTitle = normalize(title);
    if (!title || normTitle.length < 3) continue;
    if (/^(dados|bom\s*dia|boa\s*tarde|insta|site|retirada|unidades|pix|sinal|garantia)/.test(normTitle)) continue;

    const itemsText = (Array.isArray(qr.items) ? qr.items : [])
      .filter((i) => i?.type === 'text')
      .map((i) => String(i.value || i.content || ''))
      .join(' ');
    const fullText = `${qr.aiMemory || ''} ${qr.content || qr.text || ''} ${itemsText}`;

    const matches = Array.from(fullText.matchAll(/r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})|\d+(?:[.,]\d{2})?)/gi));
    const validPrices = matches
      .map((m) => parseBrlNumber(m[1]))
      .filter((p) => p > 0);
    if (validPrices.length === 0) continue;

    const highPrice = Math.max(...validPrices);
    const lowPrice = Math.min(...validPrices);
    const promoPrice = validPrices.length >= 2 && lowPrice < highPrice ? lowPrice : null;

    const displayName = title.replace(/^(?:script|promo)\s+/i, '').trim() || title;
    const dedupe = normalize(displayName);

    if (byNormName.has(dedupe)) {
      const existing = byNormName.get(dedupe);
      const allCandidates = [
        existing.price,
        existing.promoPrice,
        highPrice,
        promoPrice,
      ].filter((v) => Number.isFinite(v) && v > 0);
      const nextHigh = Math.max(...allCandidates);
      const nextLow = Math.min(...allCandidates);
      existing.price = nextHigh;
      existing.promoPrice = nextLow < nextHigh ? nextLow : null;
      continue;
    }

    const entry = {
      id: `qr_${qr.id}`,
      quickReplyId: qr.id,
      storeId: qr.storeId || storeId || null,
      name: displayName,
      description: String(qr.aiMemory || fullText).slice(0, 220),
      price: highPrice,
      promoPrice,
      unit: /milheiro/i.test(fullText) ? 'milheiro' : 'un',
      category: qr.category || 'Respostas Rápidas',
      stock: 10,
      source: 'quick_reply',
    };
    byNormName.set(dedupe, entry);
    entries.push(entry);
  }

  return entries;
}

/**
 * Builds dynamic, store-agnostic Reusable Memory block (Text, Image, Audio, Video, Flow)
 * for any store and any niche without bloating token budgets.
 */
function buildCoupledQuickReplyMemory(quickReplies = [], { agent = null, message = '', companyId = 'default', matchedCapability = null, relevantCapabilities = [] } = {}) {
  if (!Array.isArray(quickReplies) || quickReplies.length === 0) {
    return 'Nenhuma resposta rápida cadastrada na loja.';
  }

  const lines = [
    '=== [MEMÓRIA REUTILIZÁVEL DA LOJA: RESPOSTAS RÁPIDAS, IMAGENS, ÁUDIOS & VÍDEOS] ===',
    'Use os recursos abaixo quando forem ideais para responder sem inventar dados:',
    '- Pode citar trechos de texto/condições naturalmente ou acionar "trigger_quick_reply" / "send_media" no :::analysis.',
  ];

  const prioritized = [];
  const seenIds = new Set();
  const pushQr = (qr) => {
    if (!qr || !qr.id || seenIds.has(qr.id)) return;
    seenIds.add(qr.id);
    prioritized.push(qr);
  };

  if (matchedCapability?.quickReply) pushQr(matchedCapability.quickReply);
  for (const rc of Array.isArray(relevantCapabilities) ? relevantCapabilities : []) {
    if (rc?.quickReply) pushQr(rc.quickReply);
  }
  for (const qr of quickReplies) {
    if (matchedCapability?.id && qr.id === matchedCapability.id) pushQr(qr);
  }
  for (const qr of quickReplies) {
    if (prioritized.length >= 3) break;
    pushQr(qr);
  }

  for (const qr of prioritized.slice(0, 3)) {
    const items = Array.isArray(qr.items) && qr.items.length > 0 ? qr.items : (Array.isArray(qr.steps) ? qr.steps : []);
    const images = items.filter((i) => i?.type === 'image' && i?.value);
    const audios = items.filter((i) => i?.type === 'audio' && i?.value);
    const videos = items.filter((i) => i?.type === 'video' && i?.value);
    if (qr.mediaUrl && qr.mediaType === 'image' && images.length === 0) images.push({ value: qr.mediaUrl });
    if (qr.mediaUrl && qr.mediaType === 'audio' && audios.length === 0) audios.push({ value: qr.mediaUrl });

    const textParts = [
      qr.aiMemory ? `Contexto: ${String(qr.aiMemory).slice(0, 140)}` : '',
      (() => {
        const txt = items.find((i) => i?.type === 'text' && i?.value?.trim())?.value || qr.content || qr.text || '';
        return txt ? `Texto: "${String(txt).replace(/\n+/g, ' ').slice(0, 180)}"` : '';
      })(),
      images.length > 0 ? `Img(${images.length}): ${images[0].value}` : '',
      audios.length > 0 ? `Áudio(${audios.length}): ${audios[0].value}` : '',
      videos.length > 0 ? `Vídeo(${videos.length}): ${videos[0].value}` : '',
    ].filter(Boolean);

    lines.push(`▶ "${qr.title}" (ID: "${qr.id}") | ${textParts.join(' | ')}`);
  }

  return lines.join('\n');
}

function formatCapabilitiesForPrompt(quickReplies = []) {
  if (!Array.isArray(quickReplies) || quickReplies.length === 0) {
    return 'Nenhuma capacidade de resposta rápida registrada.';
  }
  const lines = ['--- [CATÁLOGO DE CAPACIDADES E RESPOSTAS RÁPIDAS DA LOJA] ---'];
  for (const qr of quickReplies.slice(0, 20)) {
    const id = qr.id;
    const title = qr.title || qr.label || qr.cmd || 'Recurso';
    const items = Array.isArray(qr.items) && qr.items.length > 0 ? qr.items : (qr.steps || []);
    const types = extractAvailableMediaTypes(qr);
    const mediaBadge = types.length > 0 ? ` [Mídias: ${types.join(', ')}]` : '';
    const firstText = items.find((i) => i?.type === 'text' && i?.value)?.value || qr.content || qr.text || '';
    const textPreview = firstText ? ` - "${String(firstText).replace(/\n+/g, ' ').slice(0, 120)}"` : '';
    lines.push(`* "${title}" (ID: ${id})${mediaBadge}${textPreview}`);
  }
  return lines.join('\n');
}

module.exports = {
  filterQuickRepliesForStore,
  searchQuickReplies,
  findRelevantQuickRepliesForContext,
  findBestMatchForContext,
  extractCatalogEntriesFromQuickReplies,
  formatCapabilitiesForPrompt,
  buildCoupledQuickReplyMemory,
};
