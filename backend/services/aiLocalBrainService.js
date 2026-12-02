const { query } = require('../src/infrastructure/config/database');
const quickReplyCapability = require('./quickReplyCapability');

// Cache em memória para evitar sobrecarregar o DB
// agentKey: { lastFetched: timestamp, events: [...] }
const localCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const MIN_SIMILARITY_THRESHOLD = 0.80; // 80% de similaridade

/**
 * Normaliza string para comparação (minúsculo, sem acentos, pontuações)
 */
function normalizeText(text) {
  if (!text) return '';
  return text.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/gi, '')
    .trim();
}

/**
 * Extrai bigramas de uma string
 */
function getBigrams(str) {
  const bigrams = [];
  for (let i = 0; i < str.length - 1; i++) {
    bigrams.push(str.slice(i, i + 2));
  }
  return bigrams;
}

/**
 * Sørensen–Dice coefficient para comparar duas strings
 * Retorna de 0.0 (totalmente diferente) a 1.0 (idêntico)
 */
function stringSimilarity(str1, str2) {
  const s1 = normalizeText(str1);
  const s2 = normalizeText(str2);

  if (s1 === s2) return 1.0;
  if (s1.length < 2 || s2.length < 2) return 0.0;

  const bigrams1 = getBigrams(s1);
  const bigrams2 = getBigrams(s2);

  let intersection = 0;
  for (let i = 0; i < bigrams1.length; i++) {
    for (let j = 0; j < bigrams2.length; j++) {
      if (bigrams1[i] === bigrams2[j]) {
        intersection++;
        bigrams2[j] = null; // evita contar duas vezes
        break;
      }
    }
  }

  return (2.0 * intersection) / (bigrams1.length + bigrams2.length);
}

/**
 * Busca no cache ou DB os aprendizados ativos do agente
 */
async function getAgentLearnedEvents(agentKey, companyId) {
  const cacheKey = `${agentKey}_${companyId}`;
  const cached = localCache.get(cacheKey);

  if (cached && (Date.now() - cached.lastFetched < CACHE_TTL_MS)) {
    return cached.events;
  }

  try {
    const { rows } = await query(
      `SELECT customer_question, human_answer, ai_response
       FROM agent_learning_events
       WHERE agent_key = $1 AND company_id = $2 
         AND status IN ('applied', 'auto_learned') AND human_answer IS NOT NULL`,
      [agentKey, companyId]
    );
    
    localCache.set(cacheKey, {
      lastFetched: Date.now(),
      events: rows || []
    });

    return rows || [];
  } catch (error) {
    console.error('[LOCAL BRAIN] Erro ao buscar conhecimentos do agente:', error);
    return [];
  }
}

/**
 * Avalia correspondência direta com as 77 Respostas Rápidas, Mídias e Catálogo da loja (Rota Rápida VPS).
 * Retorna resposta imediata com mídias anexadas (<10ms, 0 tokens).
 */
async function matchQuickReplyFastPath(messageText, { companyId = 'default', bestQuickReplyMatch = null, agent = null, history = [] } = {}) {
  if (!messageText || typeof messageText !== 'string' || messageText.trim().length < 2) {
    return null;
  }

  const norm = messageText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  // Se o cliente está enviando dados de endereço ou documento, não interceptar com FAQ genérico
  const isSubmission = /\b(cpf|rua|numero|bairro|cep|pagar|chave pix)\b/i.test(norm) && norm.length > 30;
  if (isSubmission && !norm.includes('qual') && !norm.includes('como') && !norm.includes('onde')) {
    return null;
  }

  // Perguntas comerciais, cotações, cálculos, valores, unidades, promoções, dúvidas ou aconselhamento
  // NUNCA devem ser interceptadas por rota rápida estática! Elas necessitam do raciocínio da LLM neural!
  const isConsultativeOrPricing = /\b(quanto|custa|fica|pre[cç]o|valor|valores|promo[cç][aã]o|promo[cç][oõ]es|desconto|descontos|unidade|unidades|saco|sacos|pacote|pacotes|pe[cç]a|pe[cç]as|caixa|caixas|metro|m2|m3|or[cç]amento|cota[cç][aã]o|parcel|vezes|juros|avista|a vista|entrega|prazo|frete|ideia|ideias|recomenda|sugere|op[cç][aã]o|op[cç][oõ]es|diferen[cç]a|como funciona|qual o melhor|vale a pena)\b/i.test(norm);
  if (isConsultativeOrPricing) {
    return null;
  }

  let match = bestQuickReplyMatch;
  if (!match) {
    try {
      match = await quickReplyCapability.findBestMatchForContext({
        message: messageText,
        companyId,
      });
    } catch (_) {
      return null;
    }
  }

  if (!match) return null;
  if (!match.content && !match.selectedMediaItem) return null;

  // Critérios para rota rápida instantânea:
  // 1) Solicitação explícita de mídia com item correspondente (foto, áudio, catálogo, comprovante)
  // 2) Operações financeiras/cadastrais diretas (chave pix, dados de pagamento)
  // NUNCA acionar rota estática para produtos, cotações, preços ou dúvidas consultivas.
  const hasExplicitMedia = Boolean(match.requestedMediaType && match.selectedMediaItem);
  const isDirectPixOrPayment = (norm.includes('pix') || norm.includes('chave pix')) && match.score >= 50;

  if (!hasExplicitMedia && !isDirectPixOrPayment) {
    return null;
  }

  let responseText = (match.content && match.content.trim()) || '';
  if (responseText.startsWith('{')) {
    try {
      const parsed = JSON.parse(responseText);
      if (typeof parsed.text === 'string') {
        responseText = parsed.text.trim();
      }
      const mediaItem = (parsed.items || []).find(i => i.type && i.type !== 'text');
      if (mediaItem) {
        match.selectedMediaItem = {
          type: mediaItem.type,
          value: mediaItem.value || mediaItem.mediaUrl || mediaItem.content,
          caption: mediaItem.caption || '',
        };
      } else if (parsed.mediaUrl) {
        match.selectedMediaItem = {
          type: parsed.mediaType || 'image',
          value: parsed.mediaUrl,
          caption: parsed.filename || '',
        };
      }
    } catch (_) {}
  }

  if (!responseText) {
    const isAudio = match.requestedMediaType === 'audio' || match.selectedMediaItem?.type === 'audio';
    const isImage = match.requestedMediaType === 'image' || match.selectedMediaItem?.type === 'image';
    const isPix = norm.includes('pix') || match.title?.toLowerCase().includes('pix');

    if (isPix && isAudio) {
      responseText = 'Segue o áudio oficial da loja com as informações para pagamento via PIX:';
    } else if (isAudio) {
      responseText = 'Segue o áudio oficial com a explicação detalhada:';
    } else if (isImage) {
      responseText = 'Aqui está a foto solicitada do nosso catálogo:';
    } else {
      responseText = 'Segue a informação oficial solicitada da nossa loja:';
    }
  }
  const analysis = {
    trigger_quick_reply: match.id,
    fast_path: true,
    confidence: match.score,
    source: 'vps_fast_path',
  };

  if (match.selectedMediaItem) {
    analysis.send_media = {
      type: match.requestedMediaType || match.selectedMediaItem.type || 'image',
      value: match.selectedMediaItem.value,
      caption: match.selectedMediaItem.caption || '',
    };
  }

  return {
    text: responseText,
    analysis,
    trigger_quick_reply: match.id,
    send_media: analysis.send_media,
    source: 'quick_reply_fast_path',
    score: match.score,
    matchId: match.id,
    title: match.title,
  };
}

/**
 * Consulta a "Mente Local / Rota Rápida" do agente na VPS para responder sem gastar tokens.
 * @param {string} agentKey 
 * @param {string} companyId 
 * @param {string} messageText Mensagem de entrada do cliente
 * @param {object} options Opções adicionais (bestQuickReplyMatch, agent, history, contact)
 * @returns {object|null} Objeto { text, analysis, send_media, trigger_quick_reply } ou null
 */
async function queryLocalBrain(agentKey, companyId, messageText, options = {}) {
  if (!messageText || messageText.length < 2) return null;

  // 1. Rota Rápida VPS: correspondência exata ou de alta confiança com respostas rápidas e catálogo
  try {
    const fastMatch = await matchQuickReplyFastPath(messageText, {
      companyId,
      bestQuickReplyMatch: options.bestQuickReplyMatch,
      agent: options.agent,
      history: options.history,
    });
    if (fastMatch) {
      console.log(`[LOCAL BRAIN] Rota Rápida VPS acionada! Score: ${fastMatch.score}, Item: "${fastMatch.title}"`);
      return fastMatch;
    }
  } catch (err) {
    console.warn('[LOCAL BRAIN] Fast path match error:', err.message);
  }

  // 2. Aprendizados prévios do agente (agent_learning_events)
  if (messageText.length >= 5) {
    const learnedEvents = await getAgentLearnedEvents(agentKey, companyId);
    if (learnedEvents.length > 0) {
      let bestMatch = null;
      let highestScore = 0;

      for (const event of learnedEvents) {
        const score = stringSimilarity(messageText, event.customer_question);
        if (score > highestScore) {
          highestScore = score;
          bestMatch = event;
        }
      }

      if (highestScore >= MIN_SIMILARITY_THRESHOLD && bestMatch && bestMatch.human_answer) {
        console.log(`[LOCAL BRAIN] Match aprendido encontrado! (Score: ${(highestScore*100).toFixed(1)}%). Ignorando chamada à LLM.`);
        console.log(`[LOCAL BRAIN] Pergunta: "${messageText}" => Match: "${bestMatch.customer_question}"`);
        return {
          text: bestMatch.human_answer,
          analysis: { learned_match: true, fast_path: true },
          source: 'learned_events',
          score: highestScore,
        };
      }
    }
  }

  return null;
}

/**
 * Função de Auto-Aprendizado
 * Memoriza automaticamente respostas da IA que foram bem-sucedidas.
 */
async function autoLearn(agentKey, companyId, customerQuestion, aiResponse) {
  if (!customerQuestion || customerQuestion.length < 15) return;
  if (!aiResponse || aiResponse.length < 15) return;

  try {
    await query(
      `INSERT INTO agent_learning_events (
         agent_key, company_id, event_type, customer_question,
         human_answer, ai_response, status, created_at, resolved_at
       ) VALUES ($1, $2, 'knowledge_gap', $3, $4, $4, 'auto_learned', NOW(), NOW())`,
      [agentKey, companyId, customerQuestion, aiResponse]
    );

    // Invalida o cache local para carregar o novo aprendizado na próxima vez
    const cacheKey = `${agentKey}_${companyId}`;
    localCache.delete(cacheKey);

    console.log(`[LOCAL BRAIN] Auto-aprendizado realizado com sucesso para o agente ${agentKey}`);
  } catch (err) {
    console.error('[LOCAL BRAIN] Erro ao salvar auto-aprendizado:', err.message);
  }
}

/**
 * Sintetiza uma resposta inteligente e altamente personalizada utilizando o Cérebro Local,
 * ProductBrain e QuoteEngine quando o provedor externo está indisponível ou para respostas instantâneas.
 */
async function synthesizeIntelligentPersonaResponse({
  agent = {},
  store = null,
  message = '',
  history = [],
  companyId = 'default'
} = {}) {
  const agentName = String(agent?.name || 'Atendente').trim();
  const agentRole = String(agent?.role || 'Consultor Comercial').trim();
  const storeName = String(store?.name || agent?.company || 'Nossa Loja').trim();
  const norm = normalizeText(message);

  const productBrain = require('./productBrain');
  const quoteEngine = require('./quoteEngine');

  const normRole = normalizeText(agentRole);
  const normStoreName = normalizeText(storeName);
  const roleMentionsStore = Boolean(normStoreName && normRole.includes(normStoreName));
  const cleanRoleForGreeting = roleMentionsStore
    ? agentRole.replace(new RegExp(`\\s*[—–-]\\s*${storeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '').trim()
    : agentRole;

  // 1. Detecção de Saudações e Cumprimentos
  const isGreeting = /\b(oi|ola|olá|bom dia|boa tarde|boa noite|tudo bem|como vai|e ai|opa)\b/i.test(norm) && norm.length <= 40;
  if (isGreeting) {
    let timeGreeting = 'Olá';
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) timeGreeting = 'Bom dia';
    else if (hour >= 12 && hour < 18) timeGreeting = 'Boa tarde';
    else timeGreeting = 'Boa noite';

    const introRolePart = roleMentionsStore
      ? (cleanRoleForGreeting && normalizeText(cleanRoleForGreeting) !== normStoreName
          ? `${cleanRoleForGreeting} da ${storeName}`
          : storeName)
      : `${agentRole} da ${storeName}`;

    return `${timeGreeting}! Tudo bem? Aqui é ${agentName}, ${introRolePart}. Como posso ajudar você hoje?`;
  }

  // 2. Detecção de Dúvidas de Pagamento / PIX / Desconto
  const isPaymentQuery = /\b(pix|desconto|cartao|cartão|parcel|parcela|parcelam|vezes|juros|pagamento|forma de pagamento)\b/i.test(norm);
  if (isPaymentQuery && !norm.includes('orcamento') && !norm.includes('cotação')) {
    const storePolicies = store?.policies || agent?.policies;
    if (storePolicies) {
      return `${storePolicies} Se você já tiver os itens desejados, posso calcular seu orçamento agora mesmo!`;
    }
    return `Me diga quais itens e quantidades você precisa que eu confirmo as formas de pagamento disponíveis aqui na ${storeName}!`;
  }

  const targetStoreId = store?.id || agent?.storeId || null;

  // 3. Detecção de Memória do Cliente / Conversa
  const isMemoryQuery = /\b(qual\s+[eé]\s+o\s+meu\s+nome|quem\s+sou\s+eu|meu\s+nome|lembra\s+de\s+mim|de\s+onde\s+eu\s+sou)\b/i.test(norm);
  if (isMemoryQuery && Array.isArray(history) && history.length > 0) {
    let userName = null;
    let userCity = null;
    for (const h of history) {
      const txt = h.content || h.text || '';
      const nameMatch = txt.match(/meu nome [eé]\s+([A-Za-zÀ-ÖØ-öø-ÿ]+)/i) || txt.match(/sou\s+(?:o|a)?\s+([A-Za-zÀ-ÖØ-öø-ÿ]+)/i);
      if (nameMatch && !userName) {
        userName = nameMatch[1];
      }
      const cityMatch = txt.match(/(?:sou|moro)\s+(?:de|em)\s+([A-Za-zÀ-ÖØ-öø-ÿ\s]+)/i);
      if (cityMatch && !userCity) {
        userCity = cityMatch[1].trim();
      }
    }
    if (userName) {
      return `Você é ${userName}${userCity ? ` de ${userCity}` : ''}! Como posso te ajudar hoje aqui na ${storeName}?`;
    }
  }

  // 3.5 Detecção de Canais Digitais (Site / Instagram) e Info Completa da Loja (100% agnóstico por loja)
  const isChannelQuery = /\b(site|website|instagram|insta|facebook|rede\s+social|redes\s+sociais)\b/i.test(norm);
  const isLocationQuery = /\b(onde\s+fica|onde\s+(?:voces|vcs)\s+(?:estao|ficam)|endereco|localizacao|loja\s+fisica|horario(?:\s+de\s+funcionamento)?|funcionamento|tempo\s+de\s+mercado|quantos\s+anos)\b/i.test(norm);
  if (isChannelQuery || isLocationQuery) {
    const bioSource = [store?.policies, store?.website, agent?.memory, agent?.faq, agent?.personality]
      .filter((v) => typeof v === 'string' && v.trim())
      .join('\n');
    const igMatch = bioSource.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s)\],]+/i);
    const webMatch = String(store?.website || '').trim() ||
      (bioSource.match(/https?:\/\/(?!(?:www\.)?instagram\.com|wa\.me|whatsapp\.com)[a-z0-9.-]+\.[a-z]{2,}[^\s)\],]*/i)?.[0] || '');
    const yearsMatch = bioSource.match(/mais\s+de\s+\d+\s+anos[^\n.]*/i) || bioSource.match(/\d+\s+anos\s+no\s+mercado[^\n.]*/i);
    const hours = store?.business_hours || agent?.hours || '';
    const addr = store?.address || '';

    const parts = [];
    if (isChannelQuery) {
      if (igMatch?.[0] && webMatch) {
        parts.push(`Nosso site oficial é ${webMatch} e nosso Instagram é ${igMatch[0]}.`);
      } else if (igMatch?.[0]) {
        parts.push(`Nosso canal oficial online é o Instagram: ${igMatch[0]} (não temos outro site separado cadastrado; atendemos também por aqui no WhatsApp).`);
      } else if (webMatch) {
        parts.push(`Nosso site oficial é ${webMatch}.`);
      } else {
        parts.push(`Nosso atendimento oficial acontece diretamente aqui pelo WhatsApp da ${storeName}.`);
      }
    }
    if (isLocationQuery) {
      if (addr) parts.push(`Ficamos na ${addr}.`);
      if (hours) parts.push(`Horário: ${hours}.`);
      if (yearsMatch?.[0]) parts.push(`Temos ${yearsMatch[0].trim()}.`);
    }
    if (parts.length > 0) {
      const cta = isChannelQuery && !isLocationQuery
        ? 'Fique à vontade para acompanhar por lá ou continuar seu pedido comigo!'
        : 'Qual material você procura hoje?';
      return `${parts.join(' ')} ${cta}`;
    }
  }

  // 4. Análise Determinística de Catálogo, Preços por Unidade/Milheiro/Centena e Itens Fora de Catálogo
  try {
    const catalogPricingEngine = require('./catalogPricingEngine');
    const dbProducts = await productBrain.getStoreCatalog({ companyId, storeId: targetStoreId, limit: 60 }).catch(() => []);
    const pricing = catalogPricingEngine.analyzeMessagePricing({
      message,
      history,
      dbProducts,
      agent,
      store,
    });

    const wantsDelivery = /\b(entrega|entregar|entregam|frete|cep|endere[cç]o|bairro)\b/i.test(norm);
    const wantsPickup = /\b(retirada|retirar|buscar|pegar\s+na\s+loja)\b/i.test(norm);
    const formatAmbiguousBlock = (amb) => {
      const opts = amb.variants
        .map((v) =>
          amb.hasExplicitQuantity
            ? `${v.name} (${catalogPricingEngine.formatBrl(v.lineTotal)})`
            : `${v.name} (${catalogPricingEngine.formatBrl(v.unitPrice)}/${v.unitLabel})`
        )
        .join(', ');
      const qtyLead = amb.hasExplicitQuantity ? ` para ${amb.requestedQuantity} ${amb.query}` : ` para ${amb.query}`;
      return `Temos${qtyLead}: ${opts} — qual modelo você prefere?`;
    };
    const missingSuffix = pricing.missingItems.length > 0
      ? ` Também vou confirmar ${pricing.missingItems.join(', ')} com a equipe!`
      : '';

    if (pricing.matchedItems.length > 0 && pricing.ambiguousMatches.length > 0) {
      const qtyItems = pricing.matchedItems.filter((m) => m.hasExplicitQuantity);
      const matchedPart = qtyItems.length > 0
        ? (qtyItems.length === 1
            ? `Para ${qtyItems[0].quantity} ${qtyItems[0].name}, o valor fica em ${catalogPricingEngine.formatBrl(qtyItems[0].lineTotal)}.`
            : `${qtyItems.map((it) => `${it.quantity} ${it.name}: ${catalogPricingEngine.formatBrl(it.lineTotal)}`).join(' e ')}, totalizando ${catalogPricingEngine.formatBrl(pricing.productsSubtotal)}.`)
        : `Temos ${pricing.matchedItems.map((it) => `${it.name} (${catalogPricingEngine.formatBrl(it.unitPrice)}/${it.unitLabel})`).join(', ')}.`;
      const ambPart = pricing.ambiguousMatches.map(formatAmbiguousBlock).join(' ');
      return `${matchedPart} ${ambPart}${missingSuffix}`.trim();
    }

    if (pricing.matchedItems.length > 0 && pricing.ambiguousMatches.length === 0) {
      const hasQty = pricing.matchedItems.some((m) => m.hasExplicitQuantity);
      if (hasQty) {
        const itemsSummary = pricing.matchedItems.length === 1
          ? `Para ${pricing.matchedItems[0].quantity} ${pricing.matchedItems[0].name}, o valor fica em ${catalogPricingEngine.formatBrl(pricing.matchedItems[0].lineTotal)}`
          : `${pricing.matchedItems.map((it) => `${it.quantity} ${it.name}: ${catalogPricingEngine.formatBrl(it.lineTotal)}`).join(' e ')}, totalizando ${catalogPricingEngine.formatBrl(pricing.productsSubtotal)}`;
        if (wantsDelivery && pricing.freight) {
          return `${itemsSummary}.\nProdutos: ${catalogPricingEngine.formatBrl(pricing.productsSubtotal)}\nFrete: ${catalogPricingEngine.formatBrl(pricing.freight.amount)}\nTotal: ${catalogPricingEngine.formatBrl(pricing.orderTotal)}\nQual é o seu endereço para entrega?${missingSuffix}`;
        }
        if (wantsPickup) {
          return `${itemsSummary} (retirada na loja sem frete).${missingSuffix} Posso fechar seu pedido?`;
        }
        return `${itemsSummary}.${missingSuffix} Prefere entrega ou retirada na loja?`;
      }
      const listed = pricing.matchedItems
        .map((it) => `${it.name} (${catalogPricingEngine.formatBrl(it.unitPrice)}/${it.unitLabel})`)
        .join(', ');
      return `Trabalhamos com ${listed}.${missingSuffix} Quantas unidades você precisa?`;
    }

    if (pricing.ambiguousMatches.length > 0 && pricing.matchedItems.length === 0) {
      return `${pricing.ambiguousMatches.map(formatAmbiguousBlock).join(' ')}${missingSuffix}`.trim();
    }

    if (pricing.isUnknownCatalogRequest && pricing.missingItems.length > 0) {
      return `Não localizei ${pricing.missingItems.join(', ')} no catálogo oficial da ${storeName} — vou confirmar esse detalhe com a equipe e um atendente já te responde por aqui!`;
    }
  } catch (_) {}

  // 5. Detecção de Entrega / Frete / Prazos (quando não há produtos citados na mensagem)
  const isShippingQuery = /\b(frete|entrega|entregam|prazo|envio|mandam|caminhao|caminhão|cep)\b/i.test(norm);
  if (isShippingQuery) {
    const policies = store?.policies || agent?.policies || 'Realizamos entregas conforme a região e disponibilidade da loja.';
    return `${policies} Qual é o seu bairro ou CEP para eu verificar a entrega para você?`;
  }

  // 5b. Detecção de Cotação Legada (QuoteEngine) caso algum padrão específico não tenha sido capturado acima
  const isQuoteIntent = norm.includes('orcamento') || norm.includes('cotar') || norm.includes('cotacao') || norm.includes('quanto fica');
  const hasQuantity = /\b(\d+)\s*(sacos?|unidades?|pecas?|metros?|m2|m3|latas?|barras?|tubos?|caixas?)\b/i.test(norm);
  if (isQuoteIntent && hasQuantity) {
    try {
      const items = quoteEngine.parseNaturalLanguageItems(message);
      if (items.length > 0) {
        const quote = await quoteEngine.buildQuote({
          companyId,
          clientName: 'Cliente',
          naturalText: message,
          storeId: targetStoreId || null,
          storeName
        });
        if (quote && (quote.resolvedItems?.length > 0 || quote.quote?.items?.length > 0)) {
          return quote.formattedMessage;
        }
      }
    } catch (_) {}
  }

  // 5c. Detecção de Catálogo Geral ou "O que você vende / Quais itens você vende / Qual é o catálogo"
  const isCatalogQuery = /\b(quais\s+itens|quais\s+produtos|o\s+que\s+voc[eê]s?\s+vendem?|o\s+que\s+tem|o\s+que\s+vende|qual\s+o\s+cat[aá]logo|qual\s+[eé]\s+o\s+cat[aá]logo|itens\s+vende|trabalha\s+com|quais\s+s[aã]o\s+os\s+produtos|mostra\s+o\s+cat[aá]logo|ver\s+cat[aá]logo|lista\s+de\s+produtos|cat[aá]logo\s+completo)\b/i.test(norm)
    || norm.includes('quais itens')
    || norm.includes('quais produtos')
    || norm.includes('o que voce vende')
    || norm.includes('o que você vende')
    || norm.includes('qual o catalogo')
    || norm.includes('qual e o catalogo')
    || norm.includes('qual é o catálogo');

  if (isCatalogQuery) {
    try {
      const formattedCatalog = await productBrain.formatStoreCatalogResponse({
        companyId,
        storeId: targetStoreId,
        storeName
      });
      if (formattedCatalog) return formattedCatalog;
    } catch (_) {}
  }

  // 6. Detecção de Busca de Produtos Específicos e Perguntas Comerciais (ProductBrain)
  try {
    const isPhotoRequest = /\b(foto|fotos|imagem|imagens|foto do produto|pode mandar foto|manda foto|ver foto)\b/i.test(norm);
    const isComparisonRequest = /\b(diferen[cç]a|modelos?|tamanhos?|op[cç][oõ]es|qual a diferen[cç]a|quais tamanhos|quais os tamanhos)\b/i.test(norm);
    const isPriceRequest = /\b(quanto custa|qual o valor|qual o pre[cç]o|valor|pre[cç]o|tabela)\b/i.test(norm);

    const searchRes = await productBrain.searchProducts({ companyId, storeId: targetStoreId, queryText: message, limit: 4 });
    const searchProducts = searchRes?.products || [];

    if (searchProducts.length > 0) {
      if (isComparisonRequest || searchProducts.length > 1 && (norm.includes('tamanho') || norm.includes('modelo'))) {
        let compMsg = `Aqui na *${storeName}*, temos as seguintes opções disponíveis no catálogo oficial:\n\n`;
        searchProducts.forEach(p => {
          const priceStr = p.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          compMsg += `📦 *${p.name}*\n   💰 Preço: ${priceStr}\n\n`;
        });
        compMsg += `Qual dessas opções melhor atende à sua necessidade? Posso calcular o orçamento para você!`;
        return compMsg;
      }

      if (isPhotoRequest) {
        const top = searchProducts[0];
        const card = await productBrain.formatWhatsAppProductMessage({ companyId, productId: top.id });
        if (card && card.text) {
          return `Aqui está o produto oficial com todos os detalhes e foto do nosso catálogo:\n\n${card.text}`;
        }
      }

      if (isPriceRequest) {
        const top = searchProducts[0];
        const priceStr = top.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        return `O valor oficial de *${top.name}* aqui na *${storeName}* é *${priceStr}*. Deseja incluir no seu pedido?`;
      }

      const top = searchProducts[0];
      const priceStr = top.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      let availMsg = `Temos *${top.name}* no catálogo da *${storeName}* por *${priceStr}*.\n`;
      if (top.description) {
        availMsg += `📝 Detalhes: ${top.description}\n`;
      }
      availMsg += `\nQuantas unidades você precisa?`;
      return availMsg;
    } else {
      const askingIfSells = /\b(voc[eê]s?\s+vendem?|tem\s+|trabalha\s+com|vende\s+|possuem?|dispon[ií]vel|cat[aá]logo)\b/i.test(norm);
      const isAskingPrice = /\b(quanto custa|qual o valor|qual o pre[cç]o|or[cç]amento)\b/i.test(norm);

      if (askingIfSells || isAskingPrice) {
        await productBrain.recordCatalogGap({ companyId, term: message });
        const catSummary = await productBrain.getStoreCatalogSummary({ companyId, storeId: targetStoreId });
        if (catSummary.hasProducts) {
          const depts = catSummary.categories.map(c => c.name).join(', ');
          return `Não localizei esse item no catálogo oficial da *${storeName}*. Nossos principais departamentos são: *${depts}*. Posso confirmar com a nossa equipe ou ajudar com algum item dessas categorias?`;
        } else {
          return `Vou confirmar a disponibilidade desse item diretamente com a equipe da *${storeName}* e já te retorno!`;
        }
      }
    }
  } catch (_) {}

  // 7. Resposta Humanizada Consultiva Geral (Baseada na Identidade do Atendente)
  return `Aqui na ${storeName}, posso te ajudar com informações sobre nossos produtos, preços e prazos. O que você procura hoje?`;
}

module.exports = {
  queryLocalBrain,
  matchQuickReplyFastPath,
  synthesizeIntelligentPersonaResponse,
  autoLearn,
  stringSimilarity, // exportado p/ testes
};
