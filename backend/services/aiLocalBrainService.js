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
  const agentName = String(agent?.name || 'Camila Santos').trim();
  const agentRole = String(agent?.role || 'Consultora Comercial').trim();
  const storeName = String(store?.name || agent?.company || 'Nossa Loja').trim();
  const norm = normalizeText(message);

  const productBrain = require('./productBrain');
  const quoteEngine = require('./quoteEngine');

  // 1. Detecção de Saudações e Cumprimentos
  const isGreeting = /\b(oi|ola|olá|bom dia|boa tarde|boa noite|tudo bem|como vai|e ai|opa)\b/i.test(norm) && norm.length <= 40;
  if (isGreeting) {
    let timeGreeting = 'Olá';
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) timeGreeting = 'Bom dia';
    else if (hour >= 12 && hour < 18) timeGreeting = 'Boa tarde';
    else timeGreeting = 'Boa noite';

    return `${timeGreeting}! Tudo bem? Sou a ${agentName}, ${agentRole} da ${storeName}. Como posso ajudar você hoje com seus materiais ou projeto?`;
  }

  // 2. Detecção de Dúvidas de Pagamento / PIX / Desconto
  const isPaymentQuery = /\b(pix|desconto|cartao|cartão|parcel|parcela|parcelam|vezes|juros|pagamento|forma de pagamento)\b/i.test(norm);
  if (isPaymentQuery && !norm.includes('orcamento') && !norm.includes('cotação')) {
    return `Trabalhamos com excelentes condições de pagamento! No PIX ou à vista você garante 5% de desconto especial sobre o valor total. No cartão de crédito, parcelamos em até 12x. Se você já tiver a lista dos produtos, posso calcular seu orçamento com o desconto aplicado agora mesmo!`;
  }

  // 3. Detecção de Entrega / Frete / Prazos
  const isShippingQuery = /\b(frete|entrega|entregam|prazo|envio|mandam|caminhao|caminhão|cep)\b/i.test(norm);
  if (isShippingQuery) {
    return `Realizamos entregas com agilidade em toda a nossa região com veículos próprios e parceiros! Para pedidos acima de R$ 500,00 oferecemos condições de frete grátis ou subsidiado dependendo da localidade. Qual é o seu bairro ou CEP para eu verificar a rota e prazo certinho para você?`;
  }

  // 4. Detecção de Cotação com Quantidades (QuoteEngine)
  const hasQuantity = /\b(\d+)\s*(sacos?|unidades?|pe[cç]as?|metros?|m2|m3|latas?|barras?|tubos?|caixas?)?\b/i.test(norm);
  if (hasQuantity || norm.includes('orçamento') || norm.includes('orcamento') || norm.includes('quanto fica')) {
    try {
      const items = quoteEngine.parseNaturalLanguageItems(message);
      if (items.length > 0) {
        const quote = await quoteEngine.buildQuote(items, {
          customerName: 'Cliente',
          companyId,
          storeId: store?.id || agent?.storeId
        });
        if (quote && quote.items && quote.items.length > 0) {
          return quoteEngine.formatQuoteWhatsAppMessage(quote, agentName);
        }
      }
    } catch (_) {}
  }

  // 5. Detecção de Catálogo Geral ou "O que você vende / Quais itens você vende"
  const isCatalogQuery = /\b(quais\s+itens|quais\s+produtos|o\s+que\s+voc[eê]s?\s+vendem?|o\s+que\s+tem|o\s+que\s+vende|qual\s+o\s+cat[aá]logo|itens\s+vende|trabalha\s+com|quais\s+s[aã]o\s+os\s+produtos|mostra\s+o\s+cat[aá]logo|ver\s+cat[aá]logo|lista\s+de\s+produtos)\b/i.test(norm)
    || norm.includes('quais itens')
    || norm.includes('quais produtos')
    || norm.includes('o que voce vende')
    || norm.includes('o que você vende')
    || norm.includes('qual o catalogo')
    || norm.includes('qual é o catálogo');

  if (isCatalogQuery) {
    try {
      const catalogItems = await productBrain.getStoreCatalog({ companyId, limit: 6 });
      if (catalogItems && catalogItems.length > 0) {
        let msg = `Temos uma linha completa e especializada aqui na *${storeName}*! Veja alguns dos nossos principais produtos e destaques do catálogo:\n\n`;
        catalogItems.forEach(item => {
          const priceStr = item.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const pixStr = item.pixPrice ? item.pixPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null;
          msg += `• *${item.name}* — ${priceStr}${pixStr ? ` _(${pixStr} no PIX)_` : ''}\n`;
        });
        msg += `\nQual desses itens você gostaria de incluir no seu orçamento ou deseja consultar outro produto?`;
        return msg;
      }
    } catch (_) {}
  }

  // 6. Detecção de Busca de Produtos Específicos (ProductBrain)
  try {
    const searchRes = await productBrain.searchProducts({ companyId, queryText: message, limit: 3 });
    const searchProducts = searchRes?.products || [];
    if (searchProducts.length > 0) {
      const topProduct = searchProducts[0];
      const prodCard = await productBrain.formatWhatsAppProductMessage({ companyId, productId: topProduct.id });
      if (prodCard && prodCard.text) {
        return prodCard.text;
      }
    }
  } catch (_) {}

  // 7. Políticas e Localização
  const isLocationQuery = /\b(onde|endereco|endereço|localizacao|localização|fica|loja fisica|horario|horário|aberto|funcionamento)\b/i.test(norm);
  if (isLocationQuery) {
    const hours = store?.business_hours || 'Segunda a Sexta das 07:30 às 18:00 e Sábados das 08:00 às 13:00';
    const addr = store?.address || 'Nossa central de distribuição e loja oficial';
    return `Estamos à sua disposição! Nosso horário de funcionamento é: ${hours}. Endereço: ${addr}. Além disso, você pode fazer todo o seu pedido e orçamento diretamente comigo aqui pelo WhatsApp com entrega no seu local!`;
  }

  // 7. Resposta Humanizada Consultiva Geral (Baseada na Identidade do Atendente)
  return `Com certeza! Aqui na ${storeName}, nossa prioridade é oferecer o melhor atendimento e os melhores preços para você. Me conta um pouco mais sobre o que você precisa ou quais itens você está orçando, que eu verifico a disponibilidade e as melhores condições para você agora mesmo!`;
}

module.exports = {
  queryLocalBrain,
  matchQuickReplyFastPath,
  synthesizeIntelligentPersonaResponse,
  autoLearn,
  stringSimilarity, // exportado p/ testes
};
