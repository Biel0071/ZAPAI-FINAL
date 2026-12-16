'use strict';

const crypto = require('crypto');

function normalizeText(str = '') {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bd\s*['´`]?\s*agua\b/g, 'd agua')
    .replace(/\bdagua\b/g, 'd agua')
    .replace(/\bac\s*ii\b/g, 'ac2')
    .replace(/\bac\s*iii\b/g, 'ac3')
    .replace(/\bac\s*i\b/g, 'ac1')
    .replace(/\bcp\s*ii\b/g, 'cp2')
    .replace(/\bcp\s*iii\b/g, 'cp3')
    .replace(/\bcp\s*iv\b/g, 'cp4')
    .replace(/(\d+)\.(\d{3})\b/g, '$1$2')
    .replace(/(\d+)\s*(?:litros?|lt)\b/g, '$1l')
    .replace(/[^\w\s\d.,/()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePriceValue(raw = '') {
  let s = String(raw || '')
    .replace(/r\$/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!s) return null;

  // Brazilian format with thousands dot and decimal comma: 1.699,85
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
    s = s.replace(/,/g, '');
  } else if (s.includes(',') && !s.includes('.')) {
    s = s.replace(',', '.');
  }

  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : null;
}

function formatBrl(value) {
  const num = Number(value || 0);
  return `R$ ${num.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function toCents(value = 0) {
  const num = Number(value || 0);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function fromCents(cents = 0) {
  const num = Number(cents || 0);
  return Number.isFinite(num) ? Number((num / 100).toFixed(2)) : 0;
}

function formatCentsBrl(cents = 0) {
  return formatBrl(fromCents(cents));
}

function computeLineTotalCents(quantity = 1, unitPriceCents = 0, multiplierBase = 1) {
  const qty = Number(quantity || 0);
  const priceC = Number(unitPriceCents || 0);
  const base = Math.max(1, Number(multiplierBase || 1));
  if (!Number.isFinite(qty) || !Number.isFinite(priceC) || qty <= 0 || priceC <= 0) return 0;
  return Math.round((qty * priceC) / base);
}

function inferUnitMultiplier(unitStr = '', itemName = '') {
  const rawUnit = String(unitStr || '').trim();
  const combined = normalizeText(`${rawUnit} ${itemName}`);

  if (/\b(milheiro|milheiros|1000\s*un|1000\s*unidades|p\/\s*mil|por\s*mil)\b/i.test(combined)) {
    return { unitLabel: 'milheiro', multiplierBase: 1000 };
  }
  if (/\b(centena|centenas|100\s*un|100\s*unidades|p\/\s*100|cada\s*100)\b/i.test(combined)) {
    return { unitLabel: '100 un', multiplierBase: 100 };
  }
  const packMatch = normalizeText(rawUnit).match(/\b(?:pacote|pct|fardo|caixa|cx|kit)\s*(?:com|de|c\/)?\s*(\d{1,4})\s*(?:un|unidades?|pecas?|pcs)?\b/i);
  if (packMatch) {
    const count = Number(packMatch[1]);
    if (Number.isFinite(count) && count > 1 && count <= 5000) {
      return { unitLabel: `pacote (${count} un)`, multiplierBase: count };
    }
  }

  const cleanUnit = rawUnit
    .replace(/^por\s+/i, '')
    .replace(/[()]/g, '')
    .trim();
  return { unitLabel: cleanUnit || 'un', multiplierBase: 1 };
}

function cleanProductName(raw = '') {
  return String(raw || '')
    .replace(/^[-•*\d.)\s]+/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCatalogFromText(text = '') {
  if (!text || typeof text !== 'string') return [];

  const items = [];
  const seenKeys = new Set();
  const lines = text.split(/\r?\n/);

  const pushItem = (nameRaw, priceRaw, unitRaw = '') => {
    const name = cleanProductName(nameRaw);
    if (!name || name.length < 2) return;
    const normName = normalizeText(name);
    if (
      !normName ||
      /^(produto|item|material|descri[cç][aã]o|servi[cç]o|pre[cç]o|valor|unidade|obs)$/.test(normName) ||
      /^[-:|\s]+$/.test(name)
    ) {
      return;
    }

    const price = typeof priceRaw === 'number' ? priceRaw : parsePriceValue(priceRaw);
    if (!price || price <= 0) return;

    const { unitLabel, multiplierBase } = inferUnitMultiplier(unitRaw, name);
    const dedupeKey = `${normName}:${price.toFixed(2)}:${multiplierBase}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    items.push({
      id: null,
      name,
      normName,
      price,
      unitLabel,
      multiplierBase,
      source: 'text_catalog',
    });
  };

  for (const rawLine of lines) {
    const line = String(rawLine || '').trim();
    if (!line || line.length < 4) continue;

    // 1. Markdown table row: | Item | R$ 21,90 | saco |  OR  | Item | R$ 780,00/milheiro |
    if (line.includes('|')) {
      if (/^\|?[\s:-]+\|/.test(line)) continue; // separator row
      const cols = line
        .split('|')
        .map((c) => c.trim())
        .filter((c, idx, arr) => !(idx === 0 && c === '') && !(idx === arr.length - 1 && c === ''));
      if (cols.length >= 2) {
        let priceColIdx = cols.findIndex((c) => /^\s*r\$\s*\d+(?:[.,]\d{1,3})*(?:,\d{2}|\.\d{2})?\b/i.test(c));
        if (priceColIdx <= 0) {
          priceColIdx = cols.findIndex((c, idx) => idx > 0 && /^\s*(?:r\$\s*)?\d+(?:[.,]\d{3})*(?:,\d{2}|\.\d{2})\s*(?:\/.*)?$/i.test(c));
        }
        if (priceColIdx > 0) {
          const nameCol = cols.slice(0, priceColIdx).join(' ');
          const priceCell = cols[priceColIdx];
          const priceMatch = priceCell.match(/r?\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2}|\d+)/i);
          if (priceMatch) {
            const afterPrice = priceCell.slice(priceCell.indexOf(priceMatch[0]) + priceMatch[0].length).replace(/^[\s/]+/, '').trim();
            const unitCol = cols[priceColIdx + 1] || afterPrice || '';
            pushItem(nameCol, priceMatch[1], unitCol);
          }
        }
      }
      continue;
    }

    // 2. Bullet or plain line: "- Cimento CP II: R$ 21,90 / saco" or "Tijolo 8 furos R$ 780,00/milheiro"
    if (/÷|×|=|\b(?:ex\.|exemplo|l[oó]gica|c[aá]lculo|quantidade\s*:)\b/i.test(line)) {
      continue;
    }
    const lineMatch = line.match(
      /^(?:[-•*]|\d+[.)])?\s*(.+?)\s*(?::|—|–|-|\s)\s*r\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2}|\d+)(?:\s*(?:\/|por|cada|a)\s*([^\n(|]+))?/i
    );
    if (lineMatch) {
      const candidateName = lineMatch[1].replace(/[:\-–—]+$/, '').trim();
      // Skip policy/rule sentences that mention R$ (e.g. "Frete mínimo de R$ 30,00") or long descriptive examples
      if (
        candidateName.length <= 55 &&
        !candidateName.includes(':') &&
        !candidateName.includes('(') &&
        !/^(?:frete|entrega|minimo|mínimo|maximo|máximo|desconto|sinal|parcela|pedido|taxa|garantia|tijolos|blocos|demais)\b/i.test(normalizeText(candidateName))
      ) {
        pushItem(candidateName, lineMatch[2], lineMatch[3] || '');
      }
    }
  }

  return items;
}

function attachPromoPriceTier(existing, candidatePriceCents, { allowRaiseStandard = false } = {}) {
  const cand = Number(candidatePriceCents);
  if (!existing || !Number.isFinite(cand) || cand <= 0) return;

  const curStd = Number(existing.unitPriceCents) || 0;
  if (curStd <= 0) {
    existing.unitPriceCents = cand;
    existing.price = fromCents(cand);
    existing.priceMissing = false;
    return;
  }

  if (allowRaiseStandard) {
    const high = Math.max(curStd, cand);
    const low = Math.min(curStd, cand);
    existing.unitPriceCents = high;
    existing.price = fromCents(high);
    if (low < high) {
      const nextPromo = existing.promoUnitPriceCents ? Math.min(existing.promoUnitPriceCents, low) : low;
      existing.promoUnitPriceCents = nextPromo;
      existing.promoPrice = fromCents(nextPromo);
      existing.hasPromoPrice = true;
    }
    return;
  }

  if (cand < curStd) {
    const nextPromo = existing.promoUnitPriceCents ? Math.min(existing.promoUnitPriceCents, cand) : cand;
    existing.promoUnitPriceCents = nextPromo;
    existing.promoPrice = fromCents(nextPromo);
    existing.hasPromoPrice = true;
  }
}

function mergeCatalogSources({ dbProducts = [], quickReplies = [], agent = {}, store = {}, strictStoreIsolation = false } = {}) {
  const merged = [];
  const byNormName = new Map();
  const targetStoreId = store?.id ? String(store.id) : null;
  const agentMatchesStore = !strictStoreIsolation || !targetStoreId || !agent?.storeId || String(agent.storeId) === targetStoreId;

  const textSources = [
    ...(agentMatchesStore ? [agent?.products] : []),
    store?.products,
    store?.catalog_summary,
    ...(agentMatchesStore ? [agent?.personality, agent?.prompt, agent?.rules, agent?.faq] : []),
    store?.knowledge,
  ].filter((v) => typeof v === 'string' && v.trim().length > 0);

  const textItems = [];
  for (const src of textSources) {
    for (const item of parseCatalogFromText(src)) {
      const unitPriceCents = toCents(item.price);
      textItems.push({ ...item, unitPriceCents, priceMissing: unitPriceCents <= 0 });
    }
  }

  // Index text items to enrich DB products with unit multiplier hints if DB lacks unit text
  const textByNorm = new Map();
  for (const t of textItems) {
    if (!textByNorm.has(t.normName)) textByNorm.set(t.normName, t);
  }

  if (Array.isArray(dbProducts)) {
    for (const prod of dbProducts) {
      if (!prod || !prod.name) continue;
      if (strictStoreIsolation && targetStoreId && prod.store_id && String(prod.store_id) !== targetStoreId) {
        continue;
      }
      const rawPrice = Number(prod.price);
      const priceMissing = !Number.isFinite(rawPrice) || rawPrice <= 0;
      const price = priceMissing ? 0 : Number(rawPrice.toFixed(2));
      const unitPriceCents = toCents(price);
      const normName = normalizeText(prod.name);
      const textHint = textByNorm.get(normName);
      const { unitLabel, multiplierBase } = inferUnitMultiplier(
        prod.unit || prod.description || textHint?.unitLabel || '',
        prod.name
      );

      const priceRatio = !priceMissing && textHint?.price > 0
        ? Math.min(price, textHint.price) / Math.max(price, textHint.price)
        : 0;
      const canInheritTextUnit = Boolean(
        textHint &&
        textHint.multiplierBase > 1 &&
        (!prod.unit || /^un(?:idade)?s?$/i.test(String(prod.unit).trim())) &&
        priceRatio >= 0.35
      );

      const entry = {
        id: prod.id || null,
        storeId: prod.store_id || targetStoreId || null,
        name: String(prod.name).trim(),
        normName,
        price,
        unitPriceCents,
        promoPrice: null,
        promoUnitPriceCents: null,
        hasPromoPrice: false,
        priceMissing,
        unitLabel: multiplierBase > 1 ? unitLabel : (canInheritTextUnit ? textHint.unitLabel : unitLabel),
        multiplierBase: multiplierBase > 1 ? multiplierBase : (canInheritTextUnit ? textHint.multiplierBase : 1),
        category: prod.category || null,
        stock: Number(prod.stock || 0),
        source: 'db',
      };
      if (!byNormName.has(normName)) {
        byNormName.set(normName, entry);
        merged.push(entry);
      } else {
        attachPromoPriceTier(byNormName.get(normName), unitPriceCents, { allowRaiseStandard: true });
      }
    }
  }

  for (const t of textItems) {
    if (!byNormName.has(t.normName)) {
      const textEntry = {
        ...t,
        promoPrice: null,
        promoUnitPriceCents: null,
        hasPromoPrice: false,
        storeId: targetStoreId || null,
      };
      byNormName.set(t.normName, textEntry);
      merged.push(textEntry);
    } else {
      const existingTarget = byNormName.get(t.normName);
      if ((existingTarget.multiplierBase || 1) === (t.multiplierBase || 1)) {
        attachPromoPriceTier(existingTarget, t.unitPriceCents, { allowRaiseStandard: existingTarget.source !== 'db' });
      }
    }
  }

  // Secondary fallback from Store Quick Replies: attach lower promo prices onto matching catalog products,
  // or register secondary catalog items for products absent from official catalog sources.
  if (Array.isArray(quickReplies) && quickReplies.length > 0) {
    try {
      const quickReplyCapability = require('./quickReplyCapability');
      const qrEntries = quickReplyCapability.extractCatalogEntriesFromQuickReplies(quickReplies, {
        storeId: targetStoreId,
        companyId: store?.company_id || agent?.companyId || 'default',
      });
      for (const qrProd of qrEntries) {
        const normQr = normalizeText(qrProd.name);
        if (!normQr) continue;

        const qrHighCents = toCents(qrProd.price);
        const qrLowCents = qrProd.promoPrice ? toCents(qrProd.promoPrice) : 0;

        if (byNormName.has(normQr)) {
          const existingExact = byNormName.get(normQr);
          const allowRaise = existingExact.source === 'quick_reply';
          attachPromoPriceTier(existingExact, qrHighCents, { allowRaiseStandard: allowRaise });
          if (qrLowCents > 0) {
            attachPromoPriceTier(existingExact, qrLowCents, { allowRaiseStandard: false });
          }
          continue;
        }

        // Attach lower promo prices to authoritative DB/catalog products sharing the primary product noun/token
        const qrTokens = extractTokens(normQr).map(singularizePt).filter((tok) => tok.length >= 4);
        const coveredMatches = merged.filter((existing) => {
          if (existing.source !== 'db' && existing.source !== 'text_catalog') return false;
          const existingTokens = extractTokens(existing.normName).map(singularizePt);
          return qrTokens.length > 0 && qrTokens.every((qt) => existingTokens.includes(qt));
        });
        if (coveredMatches.length > 0) {
          for (const existingMatch of coveredMatches) {
            attachPromoPriceTier(existingMatch, qrHighCents, { allowRaiseStandard: false });
            if (qrLowCents > 0) {
              attachPromoPriceTier(existingMatch, qrLowCents, { allowRaiseStandard: false });
            }
          }
          continue;
        }

        const { unitLabel, multiplierBase } = inferUnitMultiplier(qrProd.unit || '', qrProd.name);
        const hasQrPromo = qrLowCents > 0 && qrLowCents < qrHighCents;
        const entry = {
          id: qrProd.id,
          storeId: qrProd.storeId || targetStoreId || null,
          name: qrProd.name,
          normName: normQr,
          price: qrProd.price,
          unitPriceCents: qrHighCents,
          promoPrice: hasQrPromo ? fromCents(qrLowCents) : null,
          promoUnitPriceCents: hasQrPromo ? qrLowCents : null,
          hasPromoPrice: hasQrPromo,
          priceMissing: qrHighCents <= 0,
          unitLabel,
          multiplierBase,
          category: qrProd.category || 'Respostas Rápidas',
          stock: qrProd.stock || 10,
          source: 'quick_reply',
        };
        byNormName.set(normQr, entry);
        merged.push(entry);
      }
    } catch (_) {}
  }

  return merged;
}

function parseFreightRule({ agent = {}, store = {} } = {}) {
  const combined = [
    agent?.rules,
    agent?.policies,
    agent?.personality,
    agent?.prompt,
    store?.policies,
    store?.deliveryPolicy,
    store?.knowledge,
  ]
    .filter((v) => typeof v === 'string' && v.trim())
    .join('\n');

  if (!combined) return null;

  const norm = combined.toLowerCase();
  // Match percentage range near "frete" or "taxa de entrega": e.g. "frete entre 7% e 8%", "frete de 7%–8%"
  const rangeMatch = norm.match(
    /(?:frete|taxa\s+de\s+entrega|valor\s+d[oa]\s+entrega|entrega)[^.\n]{0,100}?(\d+(?:[.,]\d+)?)\s*%?\s*(?:a|ate|até|e|-|–)\s*(\d+(?:[.,]\d+)?)\s*%/i
  );
  const singleMatch = !rangeMatch
    ? norm.match(/(?:frete|taxa\s+de\s+entrega|valor\s+d[oa]\s+entrega)[^.\n]{0,80}?(\d+(?:[.,]\d+)?)\s*%/i)
    : null;

  const activeMatch = rangeMatch || singleMatch;
  if (!activeMatch) return null;

  const minPctRaw = rangeMatch
    ? parseFloat(rangeMatch[1].replace(',', '.'))
    : parseFloat(singleMatch[1].replace(',', '.'));
  const maxPctRaw = rangeMatch
    ? parseFloat(rangeMatch[2].replace(',', '.'))
    : minPctRaw;

  if (!Number.isFinite(minPctRaw) || minPctRaw <= 0 || minPctRaw > 50 || maxPctRaw > 50) return null;

  const minPct = Math.min(minPctRaw, maxPctRaw) / 100;
  const maxPct = Math.max(minPctRaw, maxPctRaw) / 100;

  let minAmount = 0;
  let maxAmount = Number.POSITIVE_INFINITY;

  const matchStart = typeof activeMatch.index === 'number' ? activeMatch.index : 0;
  const windowText = norm.slice(matchStart, matchStart + 240);

  const minMatch = windowText.match(/m[ií]n(?:imo)?[\s.:*=]*(?:de[\s.:*=]*)?r?\$?[\s]*(\d+(?:[.,]\d+)?)/i);
  if (minMatch) {
    const parsed = parsePriceValue(minMatch[1]);
    if (parsed) minAmount = parsed;
  }

  const maxMatch = windowText.match(/m[aá]x(?:imo)?[\s.:*=]*(?:de[\s.:*=]*)?r?\$?[\s]*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d+)?)/i);
  if (maxMatch) {
    const parsed = parsePriceValue(maxMatch[1]);
    if (parsed) maxAmount = parsed;
  }

  return { minPct, maxPct, minAmount, maxAmount };
}

function calculateDeterministicFreight(subtotal, freightRule, seedText = '') {
  const sub = Number(subtotal || 0);
  if (!freightRule || !Number.isFinite(sub) || sub <= 0) return null;

  const { minPct, maxPct, minAmount = 0, maxAmount = Number.POSITIVE_INFINITY } = freightRule;
  const hashHex = crypto.createHash('sha256').update(`${sub.toFixed(2)}:${seedText}`).digest('hex');
  const ratio = (parseInt(hashHex.slice(0, 8), 16) % 1000) / 1000;

  // Keep within [minPct, maxPct], avoiding exact boundary round multipliers when range > 0
  const span = Math.max(0, maxPct - minPct);
  const pct = span > 0 ? minPct + span * (0.13 + ratio * 0.74) : minPct;
  let amount = Number((sub * pct).toFixed(2));

  if (amount < minAmount) {
    amount = Number(minAmount.toFixed(2));
  }
  if (amount > maxAmount) {
    amount = Number(maxAmount.toFixed(2));
  }

  // Avoid exact .00 round values when strictly between minAmount and maxAmount
  if (amount > minAmount && amount < maxAmount && Math.round(amount * 100) % 100 === 0) {
    const cents = 17 + (parseInt(hashHex.slice(8, 10), 16) % 69); // .17 to .85
    const nudged = Number((amount + cents / 100).toFixed(2));
    if (nudged <= maxAmount && nudged <= sub * maxPct + 0.99) {
      amount = nudged;
    } else if (amount - cents / 100 >= minAmount) {
      amount = Number((amount - cents / 100).toFixed(2));
    }
  }

  return {
    amount,
    pctApplied: Number((pct * 100).toFixed(2)),
    minAmount,
    maxAmount: Number.isFinite(maxAmount) ? maxAmount : null,
  };
}

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'da', 'do', 'das', 'dos',
  'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'pra', 'pro', 'com', 'sem', 'e', 'ou', 'que',
  'qual', 'quais', 'quanto', 'quantos', 'quantas', 'custa', 'custam', 'fica', 'ficam',
  'sai', 'saem', 'valor', 'preco', 'precos', 'quero', 'queria', 'gostaria', 'preciso',
  'precisando', 'comprar', 'levar', 'pedir', 'fazer', 'orcamento', 'cotacao', 'cotar',
  'tem', 'têm', 'voces', 'vcs', 'vc', 'voce', 'vendem', 'vende', 'vender', 'trabalham', 'trabalha',
  'possuem', 'disponivel', 'disponiveis', 'ola', 'oi', 'bom', 'boa', 'dia', 'tarde', 'noite', 'tudo',
  'bem', 'favor', 'pfv', 'ai', 'aí', 'me', 'eu', 'mim', 'ver', 'manda', 'passa', 'saber',
  'sobre', 'alugar', 'aluguel', 'un', 'unidade', 'unidades', 'saco', 'sacos', 'peca', 'pecas',
  'se', 'caso', 'algum', 'alguma', 'alguns', 'algumas', 'algo',
  'pode', 'posso', 'podes', 'calcular', 'junto', 'juntos', 'juntas', 'tipo', 'tipos', 'modelo', 'modelos', 'opcoes',
]);

const NON_PRODUCT_TOPICS = new Set([
  'site', 'website', 'instagram', 'insta', 'facebook', 'face', 'tiktok', 'youtube',
  'whatsapp', 'zap', 'telefone', 'fone', 'contato', 'numero', 'email', 'e-mail',
  'endereco', 'localizacao', 'local', 'onde', 'fica', 'bairro', 'cidade', 'municipio', 'regiao', 'cep', 'rua',
  'horario', 'horarios', 'funcionamento', 'aberto', 'abre', 'fecha', 'sabado', 'domingo',
  'entrega', 'entregam', 'entregar', 'envio', 'enviar', 'frete', 'prazo', 'distancia', 'km', 'rota', 'retirada', 'retirar', 'loja', 'deposito',
  'pix', 'cartao', 'credito', 'debito', 'dinheiro', 'boleto', 'pagamento', 'pagar',
  'parcela', 'parcelamento', 'parcelado', 'vezes', 'juros', 'desconto', 'promocao', 'promocoes', 'promo', 'oferta', 'ofertas', 'vista', 'caro', 'barato', 'nota', 'fiscal',
  'garantia', 'tempo', 'mercado', 'anos', 'catalogo', 'tabela', 'produtos', 'itens',
  'materiais', 'material', 'foto', 'fotos', 'imagem', 'imagens', 'video', 'videos',
  'atendente', 'humano', 'humana', 'pessoa', 'vendedor', 'ajuda', 'duvida', 'informacao', 'informacoes',
  'pedido', 'ficha', 'cadastro', 'dados', 'confirmar', 'confirmo', 'fechar', 'combinado',
  'total', 'soma', 'somando', 'disso', 'desse', 'dessa', 'dele', 'dela', 'deles', 'delas',
  'esse', 'essa', 'esses', 'essas', 'este', 'esta', 'estes', 'estas', 'isso', 'isto',
  'aquele', 'aquela', 'aqueles', 'aquelas', 'mesmo', 'mesma', 'sim', 'nao', 'ok', 'certo', 'beleza', 'blz', 'perfeito', 'valeu', 'obrigado', 'obrigada',
  'como', 'funciona', 'funcionar', 'explica', 'explicar', 'detalhe', 'detalhes', 'tudo', 'certinho',
]);

function extractTokens(normText = '') {
  return normText
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter((t) => (t.length >= 2 || /^\d+$/.test(t)) && !STOPWORDS.has(t));
}

function singularizePt(token = '') {
  if (token.endsWith('oes')) return token.slice(0, -3) + 'ao';
  if (token.endsWith('ais')) return token.slice(0, -3) + 'al';
  if (token.endsWith('eis')) return token.slice(0, -3) + 'el';
  if (token.endsWith('is') && token.length > 3) return token.slice(0, -1);
  if (token.endsWith('s') && token.length > 3 && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

function scoreCatalogMatch(queryNorm, catalogItem) {
  const itemNorm = catalogItem.normName;
  const queryTokens = extractTokens(queryNorm).map(singularizePt);
  const itemTokens = extractTokens(itemNorm).map(singularizePt);
  if (queryTokens.length === 0 || itemTokens.length === 0) return 0;

  let matchedWeight = 0;
  let exactTokenHits = 0;
  let numericMismatch = false;

  const queryNums = queryTokens.filter((t) => /^\d+l?$/.test(t));
  const itemNums = itemTokens.filter((t) => /^\d+l?$/.test(t));

  if (queryNums.length > 0 && itemNums.length > 0) {
    for (const qn of queryNums) {
      if (!itemNums.includes(qn)) {
        numericMismatch = true;
      }
    }
  }
  if (numericMismatch) return 0;
  // Penalize matching an un-numbered product when the query contains an explicit numeric variant token
  const missingExplicitVariantNumber = queryNums.length > 0 && itemNums.length === 0;

  for (const qt of queryTokens) {
    if (itemTokens.includes(qt)) {
      matchedWeight += 1;
      exactTokenHits += 1;
    } else if (itemTokens.some((it) => (qt.length >= 4 && it.includes(qt)) || (it.length >= 4 && qt.includes(it)))) {
      matchedWeight += 0.55;
    }
  }

  if (matchedWeight === 0) return 0;

  let score = (matchedWeight / queryTokens.length) * 60 + (matchedWeight / itemTokens.length) * 30;
  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasWholeWordPhraseMatch =
    (queryNorm.length >= 2 && new RegExp(`(?:^|\\s)${escapeRegex(queryNorm)}(?:$|\\s)`).test(itemNorm)) ||
    (itemNorm.length >= 2 && new RegExp(`(?:^|\\s)${escapeRegex(itemNorm)}(?:$|\\s)`).test(queryNorm)) ||
    exactTokenHits === queryTokens.length;
  if (hasWholeWordPhraseMatch) score += 25;
  if (queryNums.length > 0 && queryNums.every((qn) => itemNums.includes(qn))) score += 25;

  // Require strong overlap of core non-numeric noun tokens so "betoneira" never fuzzy-matches anything
  const nonNumQuery = queryTokens.filter((t) => !/^\d+l?$/.test(t));
  const nonNumMatched = nonNumQuery.filter((qt) =>
    itemTokens.some((it) => it === qt || (qt.length >= 4 && it.includes(qt)) || (it.length >= 4 && qt.includes(it)))
  );
  if (nonNumQuery.length > 0 && nonNumMatched.length === 0) return 0;
  if (missingExplicitVariantNumber) score -= 25;

  return Math.max(0, Math.round(score));
}

function splitOrderClauses(message = '', catalog = []) {
  const rawSegments = String(message || '').split(/[\r\n;?!,]+/);
  const compoundCatalogPhrases = (Array.isArray(catalog) ? catalog : [])
    .map((item) => item?.normName || '')
    .filter((name) => name.length >= 5 && /\s+(?:e|mais|com)\s+/.test(name))
    .sort((a, b) => b.length - a.length);
  const clauses = [];

  for (const rawSeg of rawSegments) {
    let norm = normalizeText(rawSeg);
    if (!norm) continue;

    // Protect genuine multi-word catalog SKU names containing "e" / "mais" / "com"
    const maskedTokens = [];
    for (let idx = 0; idx < compoundCatalogPhrases.length; idx++) {
      const phrase = compoundCatalogPhrases[idx];
      if (norm.includes(phrase)) {
        const placeholder = `__catsku${idx}__`;
        norm = norm.split(phrase).join(placeholder);
        maskedTokens.push([placeholder, phrase]);
      }
    }

    // Split on conjunctions introducing another item, quantity, article-referenced prior item ("e os cimentos"), or price question
    const subClauses = norm
      .replace(/\s+junto\s+com\s+/g, ' __split__ ')
      .replace(
        /\s+(?:e|mais)\s+(?=\d|um\b|uma\b|dois\b|duas\b|tres\b|quatro\b|cinco\b|seis\b|sete\b|oito\b|nove\b|dez\b|quero\b|queria\b|preciso\b|tem\b|me\b|manda\b|coloca\b|bota\b|inclui\b|soma\b|adiciona\b|os\b|as\b|o\b|a\b|uns\b|umas\b|outro\b|outra\b|outros\b|outras\b|tambem\b|tbm\b|quanto\b|qual\b)/g,
        ' __split__ '
      )
      .split('__split__')
      .map((s) => {
        let restored = s.trim();
        for (const [placeholder, phrase] of maskedTokens) {
          restored = restored.split(placeholder).join(phrase);
        }
        return restored.trim();
      })
      .filter((s) => s.length >= 2);

    clauses.push(...subClauses);
  }

  return clauses;
}

function parseClauseQuantityAndQuery(clause = '') {
  let text = String(clause || '').trim();
  // Repeatedly strip leading conversational/imperative preamble words until core product/quantity expression begins
  const leadingPreambleRegex = /^(?:e\s+se(?:\s+eu)?|se(?:\s+eu)?|ola|oi|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem|tudo\s+certo|como\s+vai|tambem|tbm|agora|entao|na\s+verdade|por\s+favor|pfv|pode\s+ser|pode|posso|me\s+ver|me\s+ve|me\s+passa|me\s+diz|me\s+fala|me\s+ajuda|ver|saber|calcular|quero|queria|gostaria(?:\s+de)?|preciso(?:\s+de)?|pedir|comprar|cotar|orcamento(?:\s+de)?|troca(?:r)?\s+(?:para|pra|por)?|muda(?:r)?\s+(?:para|pra)?|altera(?:r)?\s+(?:para|pra)?|tira(?:r)?|remove(?:r)?|retira(?:r)?|cancela(?:r)?|sem|soma(?:r)?(?:\s+com)?|junto(?:\s+com)?|adiciona(?:r)?|acrescenta(?:r)?|coloca(?:r)?|inclui(?:r)?|bota(?:r)?|manda(?:r)?|mais(?=\s+(?:\d|um\b|uma\b|dois\b|duas\b|tres\b|quatro\b|cinco\b|seis\b|sete\b|oito\b|nove\b|dez\b|mil\b|cem\b|cento\b|o\b|os\b|a\b|as\b|de\b))|quanto\s+(?:custa|custam|fica|ficam|sai|saem|e)|qual(?:\s+o)?\s+(?:valor|preco)(?:\s+d[eoa]s?)?|voces\s+(?:tem|vendem)|vcs\s+(?:tem|vendem)|tem|os|as|o|a|uns|umas)\s+/i;
  let prevText = null;
  while (text !== prevText) {
    prevText = text;
    text = text.replace(leadingPreambleRegex, '').trim();
  }
  const trailingTailRegex = /\s+(?:quanto\s+(?:que\s+)?(?:custa|custam|fica|ficam|sai|saem|e)|qual\s+(?:o\s+)?(?:valor|preco)(?:\s+(?:disso|dele|dela|deles|delas|de\s+tudo|total))?|tudo\s+junto|juntos?|juntas?|por\s+favor|pfv)$/i;
  prevText = null;
  while (text !== prevText) {
    prevText = text;
    text = text.replace(trailingTailRegex, '').trim();
  }

  let quantity = 1;
  let hasExplicitQuantity = false;
  let explicitMultiplier = 1;
  let isBareQuantity = false;
  const cleanBare = text.replace(/[?!.,]+$/g, '').trim();

  // 0. Bare standalone quantity confirmation: "1000", "500", "mil", "200 sacos", "2 milheiros"
  const bareNumMatch = cleanBare.match(/^(\d+(?:[.,]\d+)?)\s*(mil|milheiros?|centenas?|sacos?|unidades?|un|pecas?|pacotes?|fardos?|caixas?)?$/i);
  if (bareNumMatch) {
    const rawNum = parseFloat(bareNumMatch[1].replace(',', '.'));
    const unitTok = String(bareNumMatch[2] || '').toLowerCase();
    if (Number.isFinite(rawNum) && rawNum > 0) {
      quantity = rawNum;
      hasExplicitQuantity = true;
      explicitMultiplier = unitTok.startsWith('mil') ? 1000 : (unitTok.startsWith('cent') ? 100 : 1);
      isBareQuantity = true;
      return { quantity, hasExplicitQuantity, explicitMultiplier, queryNorm: '', isBareQuantity };
    }
  }
  if (/^(?:um\s+)?(?:mil|milheiro)$/i.test(cleanBare)) {
    return { quantity: 1, hasExplicitQuantity: true, explicitMultiplier: 1000, queryNorm: '', isBareQuantity: true };
  }
  if (/^meio\s+milheiro$/i.test(cleanBare)) {
    return { quantity: 500, hasExplicitQuantity: true, explicitMultiplier: 1, queryNorm: '', isBareQuantity: true };
  }

  // 1a. "meio milheiro de <X>"
  const halfMilMatch = text.match(/^meio\s+milheiro\b\s*(?:de\s+)?(.+)$/i);
  if (halfMilMatch) {
    quantity = 500;
    hasExplicitQuantity = true;
    explicitMultiplier = 1;
    text = halfMilMatch[1].trim();
  } else {
    // 1b. "<N> mil" / "<N> milheiro(s)" OR standalone "mil <X>" / "um mil <X>" / "um milheiro <X>"
    const milMatch = text.match(/^(?:(\d+(?:[.,]\d+)?)|um|uma)?\s*(?:mil|milheiros?)\b\s*(?:de\s+)?(.+)$/i);
    if (milMatch) {
      quantity = milMatch[1] ? (parseFloat(milMatch[1].replace(',', '.')) || 1) : 1;
      hasExplicitQuantity = true;
      explicitMultiplier = 1000;
      text = milMatch[2].trim();
    } else {
      // 2. "<N> centena(s)"
      const centMatch = text.match(/^(\d+(?:[.,]\d+)?)\s*centenas?\b\s*(?:de\s+)?(.+)$/i);
      if (centMatch) {
        quantity = parseFloat(centMatch[1].replace(',', '.')) || 1;
        hasExplicitQuantity = true;
        explicitMultiplier = 100;
        text = centMatch[2].trim();
      } else {
        // 3. Leading quantity + optional unit, NOT followed by capacity/attribute markers like "l", "litros", "kg", "furos", "x"
        const qtyMatch = text.match(
          /^(\d+(?:[.,]\d+)?)\s*(?:(sacos?|unidades?|un|pecas?|metros?|m3|m2|caminhoes|caminhao|caixas?|latas?|baldes?|tubos?|barras?|fardos?|pacotes?)\b)?\s*(?:de\s+)?(.+)$/i
        );
        if (qtyMatch) {
          const afterNum = text.slice(qtyMatch[1].length).trim();
          const isAttributeNumber = /^(?:l|litros?|kg|furos?|x\d|em\s*1)\b/i.test(afterNum);
          if (!isAttributeNumber) {
            quantity = parseFloat(qtyMatch[1].replace(',', '.')) || 1;
            hasExplicitQuantity = true;
            text = qtyMatch[3].trim();
          }
        } else {
          const wordNums = {
            um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
            seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
            quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,
            cem: 100, cento: 100, duzentos: 200, trezentos: 300, quinhentos: 500,
          };
          const wordPattern = Object.keys(wordNums).join('|');
          const wMatch = text.match(new RegExp(`^(${wordPattern})\\s+(?:(sacos?|unidades?|un|pecas?|caminhoes|caminhao|caixas?|fardos?|pacotes?)\\s+)?(?:de\\s+)?(.+)$`, 'i'));
          if (wMatch) {
            quantity = wordNums[wMatch[1].toLowerCase()] || 1;
            hasExplicitQuantity = true;
            text = wMatch[3].trim();
          }
        }
      }
    }
  }

  return {
    quantity,
    hasExplicitQuantity,
    explicitMultiplier,
    queryNorm: text.replace(/\?+$/g, '').trim(),
    isBareQuantity,
  };
}

function isDiscountOrPromoRequest(normMessage = '') {
  return /\b(desconto|promocao|promocoes|promo|oferta|ofertas|mais\s+barato|melhor\s+preco|melhor\s+valor|menor\s+preco|menor\s+valor|abaixa|baixar|abater|negociar|ta\s+caro|esta\s+caro|muito\s+caro|a\s+vista|pix\s+tem\s+desconto|faz\s+por|consegue\s+fazer|condicao\s+especial)\b/i.test(normMessage);
}

function isInformationalOrChannelQuery(normMessage = '') {
  if (!normMessage) return true;
  if (/^(?:oi|ola|opa|bom dia|boa tarde|boa noite|tudo bem|como vai|obrigado|obrigada|valeu|ok|beleza|show|sim|nao)[!.,?\s]*$/i.test(normMessage)) {
    return true;
  }

  // Freight/delivery cost inquiries for a city/neighborhood (e.g., "Quanto custa o frete para Ribeirão das Neves?")
  if (
    /\b(?:quanto\s+custa|qual\s+(?:o\s+)?(?:valor|preco)|calcula(?:r)?)\s+(?:d[oa]\s+|o\s+|a\s+)?(?:frete|entrega|envio)\b/i.test(normMessage) ||
    /^(?:frete|entrega|entregar)\s+(?:para|em|no|na)\b/i.test(normMessage)
  ) {
    return true;
  }

  // Delivery/address/payment/social-channel inquiries (e.g., "entregam em Ribeirão das Neves?", "tem site e instagram?")
  if (
    /\b(site|website|instagram|insta|facebook|whatsapp|endereco|localizacao|onde\s+fica|horario|funcionamento|aberto|tempo\s+de\s+mercado|entregam\s+(?:no|na|em)|entrega\s+(?:no|na|em|para)|aceita\s+(?:pix|cartao)|como\s+funciona\s+o\s+pagamento)\b/i.test(normMessage) &&
    !/\b(quanto\s+custa|qual\s+o\s+preco|qual\s+o\s+valor|orcamento|cotacao)\b/i.test(normMessage)
  ) {
    return true;
  }

  const tokens = extractTokens(normMessage).map(singularizePt);
  if (tokens.length === 0) return true;

  // If ALL non-stopword tokens are non-product store/info/channel topics, it's NOT a missing product
  const nonInfoTokens = tokens.filter((t) => !NON_PRODUCT_TOPICS.has(t) && !NON_PRODUCT_TOPICS.has(t + 's') && !/^\d+$/.test(t));
  if (nonInfoTokens.length === 0) return true;

  return false;
}

function hasCommercialPurchaseIntent(normMessage = '') {
  return /\b(quanto\s+(?:custa|custam|fica|ficam|sai|saem|e|é)|qual\s+(?:o\s+)?(?:valor|preco)|preco\s+d|valor\s+d|quero|queria|gostaria|preciso|comprar|alugar|orcamento|cotacao|cotar|voces\s+(?:tem|vendem|trabalham)|vcs\s+(?:tem|vendem)|tem\s+[a-z]{3,})\b/i.test(normMessage)
    || /^\s*\d+\s+[a-z]{3,}/i.test(normMessage);
}

function classifyClauseIntentOp(rawClause = '', normMessage = '', isBareQuantity = false, hasPendingQuestion = false) {
  const clean = normalizeText(rawClause || normMessage);
  if (/\b(tira|tirar|remove|remover|retira|retirar|cancela|cancelar|nao\s+quero\s+mais)\b/i.test(clean) || /\bsem\s+(?:o|os|a|as)\s+[a-z]/i.test(clean)) {
    return 'removal';
  }
  if (isBareQuantity || (hasPendingQuestion && /^(?:sim|pode\s+ser|quero\s+esse|quero\s+essa|esse|essa|confirmado|fechado|ok|isso|desse|dessa)\b/i.test(clean))) {
    return 'confirmation';
  }
  if (/\b(troca|trocar|muda|mudar|altera|alterar|corrige|corrigir|substitui|substituir|na\s+verdade|ao\s+inves|inv[eé]s)\b/i.test(clean)) {
    return 'correction';
  }
  if (/\b(adiciona|adicionar|acrescenta|acrescentar|inclui|incluir|coloca\s+mais|soma\s+mais|quero\s+mais\s+\d+|mais\s+\d+\b)/i.test(clean)) {
    return 'addition';
  }
  if (isInformationalOrChannelQuery(clean)) {
    return 'question';
  }
  return 'selection';
}

function getFamilyTokens(name = '') {
  return extractTokens(normalizeText(name))
    .map(singularizePt)
    .filter((t) => t.length >= 3 && !/^\d+l?$/.test(t));
}

function findMatchingCartEntriesByQuery(queryNorm = '', cartMap = new Map()) {
  const qToks = extractTokens(queryNorm).map(singularizePt).filter((t) => !/^\d+l?$/.test(t));
  if (qToks.length === 0) return [];
  const hits = [];
  for (const [key, entry] of cartMap.entries()) {
    const eToks = getFamilyTokens(entry.name);
    if (qToks.some((qt) => eToks.includes(qt) || normalizeText(entry.name).includes(qt))) {
      hits.push([key, entry]);
    }
  }
  return hits;
}

function analyzeMessagePricing({
  message = '',
  history = [],
  dbProducts = [],
  quickReplies = [],
  agent = {},
  store = {},
  priorState = null,
  strictStoreIsolation = false,
} = {}) {
  const catalog = mergeCatalogSources({ dbProducts, quickReplies, agent, store, strictStoreIsolation });
  const freightRule = parseFreightRule({ agent, store });
  const normMessage = normalizeText(message);
  const promoRequested = isDiscountOrPromoRequest(normMessage);

  const emptyResult = {
    catalogCount: catalog.length,
    catalog,
    freightRule,
    matchedItems: [],
    ambiguousMatches: [],
    carryOverItems: [],
    activeCartItems: [],
    missingItems: [],
    priceMissingItems: [],
    requiresPriceValidation: false,
    quoteDefinitive: false,
    operation: 'question',
    stateDiff: {
      operation: 'question',
      operationLabel: 'Pergunta / Consulta',
      addedItems: [],
      updatedItems: [],
      removedItems: [],
      keptItems: [],
      resolvedPendingQuestions: [],
    },
    pendingQuestions: Array.isArray(priorState?.pendingQuestions) ? priorState.pendingQuestions : [],
    productsSubtotal: 0,
    productsSubtotalCents: 0,
    discountCents: 0,
    freight: null,
    freightCents: 0,
    orderTotal: 0,
    orderTotalCents: 0,
    isUnknownCatalogRequest: false,
    isInformationalQuery: false,
    promptBlock: '',
  };

  if (!normMessage) return emptyResult;

  const isInfoOnly = isInformationalOrChannelQuery(normMessage);
  const clauses = splitOrderClauses(message, catalog);
  const historyList = Array.isArray(history) ? history.slice(-16) : [];
  const reversedHistoryTexts = [...historyList]
    .reverse()
    .map((h) => normalizeText(h?.content || h?.text || ''))
    .filter(Boolean);

  // Seed working cart from persisted operational priorState when available; otherwise extract from history
  const hasPersistedCart = Boolean(priorState && Array.isArray(priorState.cartItems) && (priorState.cartItems.length > 0 || priorState.updatedAt));
  const workingCart = new Map();
  if (hasPersistedCart) {
    for (const ci of priorState.cartItems) {
      if (!ci || !ci.name) continue;
      const key = normalizeText(ci.name);
      const unitPriceCents = Number.isFinite(Number(ci.unitPriceCents)) ? Number(ci.unitPriceCents) : toCents(ci.unitPrice);
      const multiplierBase = Math.max(1, Number(ci.multiplierBase) || 1);
      const quantity = Math.max(0, Number(ci.quantity) || 0);
      if (quantity <= 0) continue;
      const lineTotalCents = Number.isFinite(Number(ci.lineTotalCents))
        ? Number(ci.lineTotalCents)
        : computeLineTotalCents(quantity, unitPriceCents, multiplierBase);
      workingCart.set(key, {
        ...ci,
        unitPriceCents,
        unitPrice: fromCents(unitPriceCents),
        multiplierBase,
        quantity,
        hasExplicitQuantity: ci.hasExplicitQuantity !== false,
        lineTotalCents,
        lineTotal: fromCents(lineTotalCents),
      });
    }
  } else if (historyList.length > 0 && catalog.length > 0) {
    const inferredPrior = extractCarryOverBasket({ history: historyList, catalog });
    for (const ci of inferredPrior) {
      const key = normalizeText(ci.name);
      const unitPriceCents = Number.isFinite(Number(ci.unitPriceCents)) ? Number(ci.unitPriceCents) : toCents(ci.unitPrice);
      const lineTotalCents = Number.isFinite(Number(ci.lineTotalCents)) ? Number(ci.lineTotalCents) : toCents(ci.lineTotal);
      workingCart.set(key, { ...ci, unitPriceCents, lineTotalCents });
    }
  }

  const priorPending = Array.isArray(priorState?.pendingQuestions) ? priorState.pendingQuestions : [];
  const priorTargetName = priorState?.lastTargetItemName || null;

  const inferContextNounForNumQuery = (numQuery, extraContextText = '') => {
    const cleanedTokens = extractTokens(numQuery)
      .map(singularizePt)
      .filter((t) => !['modelo', 'tipo', 'furo', 'furos', 'pode', 'ser', 'desse', 'dessa', 'deste', 'desta', 'tamanho', 'tam', 'num', 'numero', 'cor', 'opcao'].includes(t));
    if (!cleanedTokens.length || !cleanedTokens.every((t) => /^\d+l?$/i.test(t))) return '';

    const contextSources = [normalizeText(extraContextText), ...reversedHistoryTexts].filter(Boolean);
    if (contextSources.length === 0) return '';

    const candidates = catalog
      .map((item) => {
        const iToks = extractTokens(item.normName).map(singularizePt);
        const hasNum = cleanedTokens.every((qn) => iToks.includes(qn));
        if (!hasNum) return null;
        const nounTokens = iToks.filter((t) => t.length >= 3 && !/^\d/.test(t) && !STOPWORDS.has(t));
        const primaryNoun = nounTokens[0] || '';
        if (!primaryNoun) return null;
        const recencyRank = contextSources.findIndex((src) => {
          const srcTokens = extractTokens(src).map(singularizePt);
          return nounTokens.some((nt) => srcTokens.includes(nt) || src.includes(nt));
        });
        if (recencyRank === -1) return null;
        return { item, primaryNoun, recencyRank };
      })
      .filter(Boolean)
      .sort((a, b) => a.recencyRank - b.recencyRank);

    if (candidates.length > 0) {
      const { primaryNoun } = candidates[0];
      const suffix = /\bfuros?\b/i.test(numQuery) ? ' furos' : '';
      return `${primaryNoun} ${cleanedTokens.join(' ')}${suffix}`.trim();
    }
    return '';
  };

  const matchedItems = [];
  const ambiguousMatches = [];
  const missingItems = [];
  const priceMissingItems = [];
  const turnOps = [];
  const addedItems = [];
  const updatedItems = [];
  const removedItems = [];
  const resolvedPendingQuestions = [];
  const nextPendingQuestions = [];

  for (let clauseIdx = 0; clauseIdx < clauses.length; clauseIdx++) {
    const clause = clauses[clauseIdx];
    const parsedClause = parseClauseQuantityAndQuery(clause);
    const { quantity, hasExplicitQuantity, explicitMultiplier, isBareQuantity } = parsedClause;
    const clauseOp = classifyClauseIntentOp(clause, normMessage, isBareQuantity, priorPending.length > 0);
    if (clauseOp !== 'question' || turnOps.length === 0) {
      turnOps.push(clauseOp);
    }

    // Handle bare numeric confirmation ("1000", "200 sacos") using pending question or last active cart item
    if (isBareQuantity) {
      const effectiveQty = quantity * explicitMultiplier;
      if (priorPending.length > 0 && Array.isArray(priorPending[0].variants) && priorPending[0].variants.length > 1) {
        const pendingQ = priorPending[0];
        const variants = pendingQ.variants.map((v) => {
          const unitPriceCents = Number.isFinite(Number(v.unitPriceCents)) ? Number(v.unitPriceCents) : toCents(v.unitPrice);
          const lineTotalCents = computeLineTotalCents(effectiveQty, unitPriceCents, v.multiplierBase || 1);
          return {
            ...v,
            unitPriceCents,
            requestedQuantity: effectiveQty,
            lineTotalCents,
            lineTotal: fromCents(lineTotalCents),
          };
        });
        ambiguousMatches.push({
          _sig: variants.map((v) => v.name).sort().join('|'),
          query: pendingQ.query || 'produto',
          requestedQuantity: effectiveQty,
          hasExplicitQuantity: true,
          variants,
        });
        continue;
      }

      const targetEntry =
        (priorTargetName && workingCart.get(normalizeText(priorTargetName))) ||
        Array.from(workingCart.values()).slice(-1)[0] ||
        null;
      if (targetEntry) {
        const lineTotalCents = computeLineTotalCents(effectiveQty, targetEntry.unitPriceCents, targetEntry.multiplierBase);
        const updatedEntry = {
          ...targetEntry,
          quantity: effectiveQty,
          hasExplicitQuantity: true,
          lineTotalCents,
          lineTotal: fromCents(lineTotalCents),
        };
        workingCart.set(normalizeText(updatedEntry.name), updatedEntry);
        matchedItems.push(updatedEntry);
        updatedItems.push({ name: updatedEntry.name, previousQty: targetEntry.quantity, quantity: effectiveQty });
        continue;
      }
      continue;
    }

    let queryNorm = parsedClause.queryNorm;
    if (queryNorm) {
      const priorClausesText = clauses.slice(0, clauseIdx).join(' ');
      const contextExpanded = inferContextNounForNumQuery(queryNorm, priorClausesText);
      if (contextExpanded) queryNorm = contextExpanded;
    }
    if (!queryNorm || (clauseOp !== 'removal' && isInformationalOrChannelQuery(queryNorm))) continue;

    // Handle explicit removal ("tira os tijolos", "remove o cimento")
    if (clauseOp === 'removal') {
      const hits = findMatchingCartEntriesByQuery(queryNorm, workingCart);
      for (const [k, removed] of hits) {
        workingCart.delete(k);
        removedItems.push({ name: removed.name, quantity: removed.quantity });
      }
      continue;
    }

    const scored = catalog
      .map((item) => ({ item, score: scoreCatalogMatch(queryNorm, item) }))
      .filter((entry) => entry.score >= 30)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) {
      if (catalog.length > 0 && hasCommercialPurchaseIntent(clause) && !isInfoOnly) {
        const candidateTokens = extractTokens(queryNorm).filter(
          (t) => !NON_PRODUCT_TOPICS.has(t) && !NON_PRODUCT_TOPICS.has(singularizePt(t))
        );
        if (candidateTokens.length > 0) {
          missingItems.push(candidateTokens.join(' '));
        }
      }
      continue;
    }

    const topScore = scored[0].score;
    const tiedTop = scored.filter((s) => s.score >= topScore - 5 && s.score >= 45);
    const isVariantListQuestion = /\b(quais|tipos?|modelos?|opcoes|tamanhos?)\b/i.test(clause);

    // If customer repeats a family query (e.g. "Quero mil tijolos") and workingCart ALREADY has one disambiguated variant of that family, preserve that exact SKU!
    let resolvedViaCartVariant = null;
    if ((tiedTop.length > 1 && !isVariantListQuestion) && !hasExactDistinguishingToken(queryNorm, scored)) {
      const tiedNames = new Set(tiedTop.map((s) => normalizeText(s.item.name)));
      const inCartMatches = Array.from(workingCart.values()).filter((ci) => tiedNames.has(normalizeText(ci.name)));
      if (inCartMatches.length === 1) {
        const targetItem = tiedTop.find((s) => normalizeText(s.item.name) === normalizeText(inCartMatches[0].name))?.item;
        if (targetItem) {
          resolvedViaCartVariant = targetItem;
        }
      }
    }

    // If multiple distinct variants tie (e.g. "50 tijolos" matching 8/9/12 furos, or "quais tijolos tem?")
    if (!resolvedViaCartVariant && (tiedTop.length > 1 || (isVariantListQuestion && scored.length > 1)) && !hasExactDistinguishingToken(queryNorm, scored)) {
      const effectiveQty = quantity * explicitMultiplier;
      const variants = (isVariantListQuestion ? scored : tiedTop).slice(0, 6).map(({ item }) => {
        const unitPriceCents = Number.isFinite(Number(item.unitPriceCents)) ? Number(item.unitPriceCents) : toCents(item.price);
        const lineTotalCents = item.priceMissing ? 0 : computeLineTotalCents(effectiveQty, unitPriceCents, item.multiplierBase);
        return {
          name: item.name,
          unitPrice: fromCents(unitPriceCents),
          unitPriceCents,
          priceMissing: Boolean(item.priceMissing),
          unitLabel: item.unitLabel,
          multiplierBase: item.multiplierBase,
          requestedQuantity: effectiveQty,
          lineTotal: fromCents(lineTotalCents),
          lineTotalCents,
        };
      });
      const sig = variants.map((v) => v.name).sort().join('|');
      const existingAmbIdx = ambiguousMatches.findIndex((a) => a._sig === sig);
      if (existingAmbIdx >= 0) {
        if (hasExplicitQuantity && !ambiguousMatches[existingAmbIdx].hasExplicitQuantity) {
          ambiguousMatches[existingAmbIdx] = {
            _sig: sig,
            query: queryNorm,
            requestedQuantity: effectiveQty,
            hasExplicitQuantity,
            variants,
          };
        }
      } else {
        ambiguousMatches.push({
          _sig: sig,
          query: queryNorm,
          requestedQuantity: effectiveQty,
          hasExplicitQuantity,
          variants,
        });
      }
      continue;
    }

    const best = resolvedViaCartVariant || scored[0].item;
    if (best.priceMissing) {
      priceMissingItems.push(best.name);
    }
    const standardUnitPriceCents = Number.isFinite(Number(best.unitPriceCents)) ? Number(best.unitPriceCents) : toCents(best.price);
    const hasPromoTier = !best.priceMissing && Number(best.promoUnitPriceCents) > 0 && Number(best.promoUnitPriceCents) < standardUnitPriceCents;
    const promoApplied = Boolean(hasPromoTier && promoRequested);
    const unitPriceCents = promoApplied ? Number(best.promoUnitPriceCents) : standardUnitPriceCents;
    const effectiveQuantity = quantity * explicitMultiplier;
    const bestKey = normalizeText(best.name);
    const existingInCart = workingCart.get(bestKey);
    const finalQuantity =
      clauseOp === 'addition' && existingInCart && hasExplicitQuantity && !/\be\s+os\b/i.test(clause)
        ? existingInCart.quantity + effectiveQuantity
        : effectiveQuantity;
    const standardLineTotalCents = best.priceMissing ? 0 : computeLineTotalCents(finalQuantity, standardUnitPriceCents, best.multiplierBase);
    const lineTotalCents = best.priceMissing ? 0 : computeLineTotalCents(finalQuantity, unitPriceCents, best.multiplierBase);
    const itemDiscountCents = promoApplied ? Math.max(0, standardLineTotalCents - lineTotalCents) : 0;

    const matchedEntry = {
      id: best.id,
      storeId: best.storeId || store?.id || null,
      name: best.name,
      unitPrice: fromCents(unitPriceCents),
      unitPriceCents,
      standardUnitPrice: fromCents(standardUnitPriceCents),
      standardUnitPriceCents,
      promoUnitPrice: hasPromoTier ? fromCents(best.promoUnitPriceCents) : null,
      promoUnitPriceCents: hasPromoTier ? Number(best.promoUnitPriceCents) : null,
      promoApplied,
      discountCents: itemDiscountCents,
      priceMissing: Boolean(best.priceMissing),
      unitLabel: best.unitLabel,
      multiplierBase: best.multiplierBase,
      quantity: finalQuantity,
      hasExplicitQuantity,
      lineTotal: fromCents(lineTotalCents),
      lineTotalCents,
    };
    matchedItems.push(matchedEntry);

    if (hasExplicitQuantity && !best.priceMissing) {
      if (existingInCart) {
        updatedItems.push({ name: best.name, previousQty: existingInCart.quantity, quantity: finalQuantity });
      } else {
        addedItems.push({ name: best.name, quantity: finalQuantity });
      }
      workingCart.set(bestKey, { ...matchedEntry, hasExplicitQuantity: true });
    } else if (resolvedViaCartVariant && priorPending.length > 0) {
      resolvedPendingQuestions.push(best.name);
    }

    // Catch secondary uncataloged item joined with "e"/"mais" without quantity (e.g. "tem cimento e betoneira?")
    if (
      /\s+(?:e|mais)\s+/i.test(queryNorm) &&
      !best.normName.includes(' e ') &&
      catalog.length > 0 &&
      hasCommercialPurchaseIntent(clause) &&
      !isInfoOnly
    ) {
      const subParts = queryNorm.split(/\s+(?:e|mais)\s+/i).map((p) => p.trim()).filter(Boolean);
      for (const subPart of subParts) {
        if (!subPart || isInformationalOrChannelQuery(subPart)) continue;
        const subHasCatalogMatch = catalog.some((item) => scoreCatalogMatch(subPart, item) >= 30);
        if (!subHasCatalogMatch) {
          const candidateTokens = extractTokens(subPart).filter(
            (t) => !NON_PRODUCT_TOPICS.has(t) && !NON_PRODUCT_TOPICS.has(singularizePt(t))
          );
          if (candidateTokens.length > 0) {
            const label = candidateTokens.join(' ');
            if (!missingItems.includes(label)) missingItems.push(label);
          }
        }
      }
    }
  }

  // Reconciliation pass: if a variant clause disambiguated an earlier ambiguous quantity (same message or recent user turn),
  // transfer the requested quantity onto the specific matched variant and drop the resolved ambiguity.
  for (let i = ambiguousMatches.length - 1; i >= 0; i--) {
    const amb = ambiguousMatches[i];
    const variantNames = new Set((amb.variants || []).map((v) => normalizeText(v.name)));
    const disambiguated = matchedItems.filter((m) => variantNames.has(normalizeText(m.name)));
    if (disambiguated.length > 0) {
      for (const item of disambiguated) {
        if (!item.hasExplicitQuantity && amb.hasExplicitQuantity) {
          item.quantity = amb.requestedQuantity;
          item.hasExplicitQuantity = true;
          item.lineTotalCents = item.priceMissing ? 0 : computeLineTotalCents(item.quantity, item.unitPriceCents, item.multiplierBase);
          item.lineTotal = fromCents(item.lineTotalCents);
          if (!item.priceMissing) {
            workingCart.set(normalizeText(item.name), { ...item });
            addedItems.push({ name: item.name, quantity: item.quantity });
          }
        }
      }
      resolvedPendingQuestions.push(amb.query);
      ambiguousMatches.splice(i, 1);
    }
  }

  // Check if any matched item resolved a priorTurn pending question (e.g., Turn 2 "Pode ser do 12" resolving Turn 1 "10 tijolos")
  for (const pQ of priorPending) {
    const pVariants = new Set((pQ.variants || []).map((v) => normalizeText(v.name)));
    const resolved = matchedItems.find((m) => pVariants.has(normalizeText(m.name)));
    if (resolved) {
      resolvedPendingQuestions.push(pQ.query || resolved.name);
      if (!resolved.hasExplicitQuantity && pQ.hasExplicitQuantity && pQ.requestedQuantity) {
        resolved.quantity = pQ.requestedQuantity;
        resolved.hasExplicitQuantity = true;
        resolved.lineTotalCents = resolved.priceMissing ? 0 : computeLineTotalCents(resolved.quantity, resolved.unitPriceCents, resolved.multiplierBase);
        resolved.lineTotal = fromCents(resolved.lineTotalCents);
        if (!resolved.priceMissing) {
          workingCart.set(normalizeText(resolved.name), { ...resolved });
        }
      }
    }
  }

  // Cross-turn follow-up quantity inheritance: inherit from workingCart or recent user messages
  if (matchedItems.some((m) => !m.hasExplicitQuantity)) {
    const recentUserMsgs = historyList
      .filter((h) => h && h.role !== 'assistant' && h.from !== 'agent' && h.from !== 'bot' && !h.fromMe && !h.from_me)
      .slice(-10)
      .reverse();
    for (const item of matchedItems) {
      if (item.hasExplicitQuantity) continue;
      const inWorking = workingCart.get(normalizeText(item.name));
      if (inWorking && inWorking.hasExplicitQuantity && inWorking.quantity > 0) {
        item.quantity = inWorking.quantity;
        item.hasExplicitQuantity = true;
        item.lineTotalCents = item.priceMissing ? 0 : computeLineTotalCents(item.quantity, item.unitPriceCents, item.multiplierBase);
        item.lineTotal = fromCents(item.lineTotalCents);
        continue;
      }
      const itemFamilyTokens = getFamilyTokens(item.name);
      const matchedCatalogObj = catalog.find((c) => normalizeText(c.name) === normalizeText(item.name));
      for (const prevMsg of recentUserMsgs) {
        const prevClauses = splitOrderClauses(String(prevMsg.content || prevMsg.text || ''), catalog);
        for (let cIdx = prevClauses.length - 1; cIdx >= 0; cIdx--) {
          const parsedPrev = parseClauseQuantityAndQuery(prevClauses[cIdx]);
          if (!parsedPrev.hasExplicitQuantity || !parsedPrev.queryNorm) continue;
          const prevTokens = extractTokens(parsedPrev.queryNorm).map(singularizePt);
          const sharesExact = matchedCatalogObj ? scoreCatalogMatch(parsedPrev.queryNorm, matchedCatalogObj) >= 35 : false;
          const sharesFamily = prevTokens.some((pt) => itemFamilyTokens.includes(pt));
          if (sharesExact || sharesFamily) {
            item.quantity = parsedPrev.quantity * parsedPrev.explicitMultiplier;
            item.hasExplicitQuantity = true;
            item.lineTotalCents = item.priceMissing ? 0 : computeLineTotalCents(item.quantity, item.unitPriceCents, item.multiplierBase);
            item.lineTotal = fromCents(item.lineTotalCents);
            if (!item.priceMissing) {
              workingCart.set(normalizeText(item.name), { ...item });
            }
            break;
          }
        }
        if (item.hasExplicitQuantity) break;
      }
    }
  }

  for (const amb of ambiguousMatches) {
    nextPendingQuestions.push({
      type: 'disambiguate_variant',
      query: amb.query,
      requestedQuantity: amb.requestedQuantity,
      hasExplicitQuantity: amb.hasExplicitQuantity,
      variants: amb.variants,
    });
  }

  // Deduplicate identical matched items cleanly
  const dedupedMatched = [];
  const matchedByName = new Map();
  for (const item of matchedItems) {
    const key = normalizeText(item.name);
    const existing = matchedByName.get(key);
    if (!existing) {
      matchedByName.set(key, item);
      dedupedMatched.push(item);
    } else if (!existing.hasExplicitQuantity && item.hasExplicitQuantity) {
      Object.assign(existing, item);
    }
  }
  matchedItems.length = 0;
  matchedItems.push(...dedupedMatched);

  // If the customer asked for a discount/promo in a standalone follow-up (e.g. "tem desconto?"),
  // deterministically re-price any active cart item that has an authorized lower promotional tier.
  if (promoRequested && matchedItems.length === 0 && workingCart.size > 0) {
    for (const [cartKey, ci] of workingCart.entries()) {
      const catItem = catalog.find((c) => c.normName === cartKey || normalizeText(c.name) === cartKey);
      const stdUnitCents = Number(catItem?.unitPriceCents) || Number(ci.standardUnitPriceCents) || Number(ci.unitPriceCents) || 0;
      const promoUnitCents = Number(catItem?.promoUnitPriceCents) || Number(ci.promoUnitPriceCents) || 0;
      if (promoUnitCents > 0 && promoUnitCents < stdUnitCents) {
        const qty = Math.max(1, Number(ci.quantity) || 1);
        const multBase = Math.max(1, Number(ci.multiplierBase || catItem?.multiplierBase) || 1);
        const stdLineCents = computeLineTotalCents(qty, stdUnitCents, multBase);
        const promoLineCents = computeLineTotalCents(qty, promoUnitCents, multBase);
        const updatedEntry = {
          ...ci,
          standardUnitPrice: fromCents(stdUnitCents),
          standardUnitPriceCents: stdUnitCents,
          unitPrice: fromCents(promoUnitCents),
          unitPriceCents: promoUnitCents,
          promoUnitPrice: fromCents(promoUnitCents),
          promoUnitPriceCents: promoUnitCents,
          promoApplied: true,
          discountCents: Math.max(0, stdLineCents - promoLineCents),
          lineTotal: fromCents(promoLineCents),
          lineTotalCents: promoLineCents,
        };
        workingCart.set(cartKey, updatedEntry);
        matchedItems.push(updatedEntry);
      }
    }
  }

  // Sync workingCart into carryOverItems (items NOT already in current matchedItems/ambiguousMatches) and activeCartItems (FULL cart)
  const activeCartItems = Array.from(workingCart.values());
  const excludedCurrentNames = new Set(matchedItems.map((m) => normalizeText(m.name)));
  for (const amb of ambiguousMatches) {
    for (const v of amb.variants || []) {
      excludedCurrentNames.add(normalizeText(v.name));
    }
  }
  const carryOverItems = activeCartItems.filter((it) => !excludedCurrentNames.has(normalizeText(it.name)));

  // If customer explicitly asks for combined total/summary ("quanto fica tudo?", "soma tudo", "fecha o pedido"), merge carry-over items into matchedItems
  const wantsCombinedTotal = /\b(tudo|soma|somando|total|ao\s+todo|junto|juntos|fechar|fecha|resumo|ficha|pedido\s+todo)\b/i.test(normMessage);
  if (wantsCombinedTotal && carryOverItems.length > 0 && ambiguousMatches.length === 0) {
    for (const carry of carryOverItems) {
      matchedItems.push({ ...carry });
    }
    carryOverItems.length = 0;
  }

  // Compute totals in integer cents! Use activeCartItems when full cart exists so cross-turn subtotal is always exact;
  // also expose turn-level productsSubtotalCents accurately.
  const subtotalSource = matchedItems.some((m) => m.hasExplicitQuantity)
    ? Array.from(
        new Map([
          ...matchedItems.filter((m) => m.hasExplicitQuantity && !m.priceMissing).map((m) => [normalizeText(m.name), m]),
          ...(wantsCombinedTotal ? activeCartItems.map((c) => [normalizeText(c.name), c]) : []),
        ]).values()
      )
    : [];

  const productsSubtotalCents = subtotalSource.reduce(
    (acc, it) => acc + (Number.isFinite(Number(it.lineTotalCents)) ? Number(it.lineTotalCents) : toCents(it.lineTotal)),
    0
  );
  const productsSubtotal = fromCents(productsSubtotalCents);

  const activeCartSubtotalCents = activeCartItems.reduce(
    (acc, it) => acc + (Number.isFinite(Number(it.lineTotalCents)) ? Number(it.lineTotalCents) : toCents(it.lineTotal)),
    0
  );

  const freight = productsSubtotal > 0 && matchedItems.some((m) => m.hasExplicitQuantity)
    ? calculateDeterministicFreight(productsSubtotal, freightRule, normMessage)
    : null;
  const freightCents = freight ? toCents(freight.amount) : 0;
  const discountSource = subtotalSource.length > 0 ? subtotalSource : matchedItems;
  const discountCents = discountSource.reduce((acc, it) => acc + (Number(it.discountCents) || 0), 0);
  const originalSubtotalCents = subtotalSource.length > 0 ? productsSubtotalCents + discountCents : 0;
  const promoApplied = discountCents > 0 || matchedItems.some((m) => m.promoApplied);
  const orderTotalCents = productsSubtotalCents + freightCents;
  const orderTotal = fromCents(orderTotalCents);

  const requiresPriceValidation = priceMissingItems.length > 0;
  const quoteDefinitive = Boolean(
    matchedItems.length > 0 &&
    matchedItems.some((m) => m.hasExplicitQuantity) &&
    ambiguousMatches.length === 0 &&
    !requiresPriceValidation
  );
  const isUnknownCatalogRequest = missingItems.length > 0 && matchedItems.length === 0 && ambiguousMatches.length === 0;

  const primaryOperation = turnOps.includes('removal')
    ? 'removal'
    : turnOps.includes('correction')
    ? 'correction'
    : turnOps.includes('addition')
    ? 'addition'
    : turnOps.includes('confirmation')
    ? 'confirmation'
    : turnOps.includes('selection')
    ? 'selection'
    : 'question';

  const operationLabels = {
    addition: 'Adição ao carrinho',
    replacement: 'Substituição de item',
    removal: 'Remoção do carrinho',
    confirmation: 'Confirmação contextual',
    correction: 'Correção de item/quantidade',
    selection: 'Consulta / Seleção de item',
    question: 'Pergunta / Dúvida comercial',
  };

  const keptItems = carryOverItems.map((c) => ({ name: c.name, quantity: c.quantity, lineTotalCents: c.lineTotalCents }));

  const promptBlocks = [];
  if (matchedItems.length > 0 || ambiguousMatches.length > 0) {
    const lines = ['[CÁLCULO VERIFICADO DO CATÁLOGO DA LOJA — USE APENAS OS RESULTADOS FINAIS, SEM EXIBIR CONTAS]'];
    for (const item of matchedItems) {
      if (item.priceMissing) {
        lines.push(`- ${item.name}: preço NÃO cadastrado no sistema (SOLICITAR VALIDAÇÃO DA EQUIPE, NÃO INVENTAR PREÇO)`);
      } else if (item.promoApplied && item.promoUnitPrice) {
        const promoSuffix = item.hasExplicitQuantity
          ? ` -> ${item.quantity} un = ${formatBrl(item.lineTotal)} (economia de ${formatBrl(fromCents(item.discountCents || 0))})`
          : '';
        lines.push(
          `- ${item.name}: CONDIÇÃO PROMOCIONAL / DESCONTO AUTORIZADO (de ${formatBrl(item.standardUnitPrice)} por ${formatBrl(item.promoUnitPrice)}/${item.unitLabel})${promoSuffix}`
        );
      } else {
        const promoHint = !item.promoApplied && item.promoUnitPrice
          ? ` (preço padrão para atendimento inicial; valor promocional autorizado de ${formatBrl(item.promoUnitPrice)} SOMENTE se o cliente pedir desconto/promoção)`
          : '';
        lines.push(
          `- ${item.name}: preço base ${formatBrl(item.unitPrice)}/${item.unitLabel}` +
          (item.hasExplicitQuantity ? ` -> ${item.quantity} un = ${formatBrl(item.lineTotal)}` : '') +
          promoHint
        );
      }
    }
    if (matchedItems.length > 0 && matchedItems.some((m) => m.hasExplicitQuantity) && !requiresPriceValidation) {
      lines.push(`- Subtotal dos produtos: ${formatBrl(productsSubtotal)}`);
      if (freight) {
        lines.push(`- Frete calculado (${freight.pctApplied}% dentro da regra da loja): ${formatBrl(freight.amount)}`);
        lines.push(`- Total geral com frete: ${formatBrl(orderTotal)}`);
      }
    }
    for (const amb of ambiguousMatches) {
      lines.push(`- Opções encontradas para "${amb.query}"${amb.hasExplicitQuantity ? ` (valores calculados para ${amb.requestedQuantity} un)` : ''}:`);
      for (const v of amb.variants) {
        lines.push(
          `  • ${v.name}: ${v.priceMissing ? 'preço a confirmar' : `${formatBrl(v.unitPrice)}/${v.unitLabel}`}` +
          (amb.hasExplicitQuantity && !v.priceMissing ? ` -> ${amb.requestedQuantity} un = ${formatBrl(v.lineTotal)}` : '')
        );
      }
      lines.push('  (Apresente as opções acima ao cliente e pergunte qual modelo ele prefere, sem chutar preços.)');
    }
    if (carryOverItems.length > 0) {
      const carryText = carryOverItems
        .map((c) => `${c.quantity}x ${c.name} (${formatBrl(c.lineTotal)})`)
        .join(', ');
      lines.push(`- Carrinho já confirmado na conversa (MANTENHA preservado): ${carryText} | Subtotal acumulado do carrinho: ${formatCentsBrl(activeCartSubtotalCents)}.`);
    }
    promptBlocks.push(lines.join('\n'));
  } else if (activeCartItems.length > 0 && (hasCommercialPurchaseIntent(normMessage) || isInfoOnly)) {
    const carryLines = activeCartItems.map(
      (c) => `- ${c.quantity}x ${c.name}: ${formatBrl(c.lineTotal)}`
    );
    carryLines.push(`- Subtotal acumulado do carrinho: ${formatCentsBrl(activeCartSubtotalCents)}`);
    promptBlocks.push(['[CARRINHO ATIVO DA CONVERSA (MANTENHA PRESERVADO)]', ...carryLines].join('\n'));
  }
  if (missingItems.length > 0) {
    promptBlocks.push([
      '[ALERTA: PRODUTO FORA DO CATÁLOGO DA LOJA]',
      `- O cliente solicitou item(ns) sem cadastro/preço no catálogo oficial: ${missingItems.join(', ')}.`,
      '- PROIBIDO inventar, estimar ou chutar preço. Informe que vai confirmar com a equipe no balcão e acione atendimento humano.',
    ].join('\n'));
  }
  const promptBlock = promptBlocks.join('\n\n');

  return {
    catalogCount: catalog.length,
    catalog,
    freightRule,
    matchedItems,
    ambiguousMatches,
    carryOverItems,
    activeCartItems,
    missingItems,
    priceMissingItems,
    requiresPriceValidation,
    quoteDefinitive,
    operation: primaryOperation,
    stateDiff: {
      operation: primaryOperation,
      operationLabel: operationLabels[primaryOperation] || 'Atualização',
      addedItems,
      updatedItems,
      removedItems,
      keptItems,
      resolvedPendingQuestions,
    },
    pendingQuestions: nextPendingQuestions,
    lastTargetItemName: matchedItems[matchedItems.length - 1]?.name || priorTargetName || activeCartItems[activeCartItems.length - 1]?.name || null,
    productsSubtotal,
    productsSubtotalCents,
    activeCartSubtotalCents,
    originalSubtotalCents,
    discountCents,
    promoApplied,
    freight,
    freightCents,
    orderTotal,
    orderTotalCents,
    isUnknownCatalogRequest,
    isInformationalQuery: isInfoOnly,
    promptBlock,
  };
}

function extractCarryOverBasket({ history = [], catalog = [], currentMatchedItems = [], currentAmbiguousMatches = [] } = {}) {
  if (!Array.isArray(history) || history.length === 0 || !Array.isArray(catalog) || catalog.length === 0) {
    return [];
  }

  const basketByName = new Map();
  let pendingAmbiguous = null;
  const accumulatedTexts = [];

  for (const h of history) {
    const isAssistant = !h || h.role === 'assistant' || h.role === 'bot' || h.from === 'agent' || h.from === 'bot' || Boolean(h.fromMe || h.from_me);
    const msgText = String(h?.content || h?.text || '').trim();
    if (!msgText) continue;

    if (isAssistant) {
      accumulatedTexts.push(normalizeText(msgText));
      continue;
    }

    const clauses = splitOrderClauses(msgText, catalog);
    for (const clause of clauses) {
      const parsed = parseClauseQuantityAndQuery(clause);
      let queryNorm = parsed.queryNorm;
      if (queryNorm) {
        const cleanedNum = extractTokens(queryNorm)
          .map(singularizePt)
          .filter((t) => !['modelo', 'tipo', 'furo', 'furos', 'pode', 'ser', 'desse', 'dessa', 'deste', 'desta', 'tamanho', 'tam', 'num', 'numero', 'cor', 'opcao'].includes(t));
        if (cleanedNum.length > 0 && cleanedNum.every((t) => /^\d+l?$/i.test(t))) {
          for (let tIdx = accumulatedTexts.length - 1; tIdx >= 0; tIdx--) {
            const histStr = accumulatedTexts[tIdx];
            const cand = catalog.find((item) => {
              const iToks = extractTokens(item.normName).map(singularizePt);
              const hasNum = cleanedNum.every((qn) => iToks.includes(qn));
              const nounTokens = iToks.filter((t) => t.length >= 3 && !/^\d/.test(t) && !STOPWORDS.has(t));
              return hasNum && nounTokens.some((nt) => histStr.includes(nt));
            });
            if (cand) {
              const iToks = extractTokens(cand.normName).map(singularizePt);
              const primaryNoun = iToks.find((t) => t.length >= 3 && !/^\d/.test(t) && !STOPWORDS.has(t));
              if (primaryNoun) {
                queryNorm = `${primaryNoun} ${cleanedNum.join(' ')}`.trim();
                break;
              }
            }
          }
        }
      }

      if (!queryNorm || isInformationalOrChannelQuery(queryNorm)) continue;

      const scored = catalog
        .map((item) => ({ item, score: scoreCatalogMatch(queryNorm, item) }))
        .filter((entry) => entry.score >= 30)
        .sort((a, b) => b.score - a.score);

      if (scored.length === 0) continue;

      const topScore = scored[0].score;
      const tiedTop = scored.filter((s) => s.score >= topScore - 5 && s.score >= 45);
      if (tiedTop.length > 1 && !hasExactDistinguishingToken(queryNorm, scored)) {
        pendingAmbiguous = {
          variantNames: new Set(tiedTop.map((s) => normalizeText(s.item.name))),
          quantity: parsed.quantity * parsed.explicitMultiplier,
          hasExplicitQuantity: parsed.hasExplicitQuantity,
        };
        continue;
      }

      const best = scored[0].item;
      const bestKey = normalizeText(best.name);
      let finalQty = parsed.hasExplicitQuantity ? parsed.quantity * parsed.explicitMultiplier : null;
      if (finalQty == null && pendingAmbiguous && pendingAmbiguous.variantNames.has(bestKey) && pendingAmbiguous.hasExplicitQuantity) {
        finalQty = pendingAmbiguous.quantity;
        pendingAmbiguous = null;
      } else if (finalQty == null && basketByName.has(bestKey)) {
        finalQty = basketByName.get(bestKey).quantity;
      }
      if (finalQty != null && finalQty > 0) {
        basketByName.set(bestKey, {
          id: best.id,
          name: best.name,
          unitPrice: best.price,
          unitLabel: best.unitLabel,
          multiplierBase: best.multiplierBase,
          quantity: finalQty,
          hasExplicitQuantity: true,
          lineTotal: Number(((finalQty / best.multiplierBase) * best.price).toFixed(2)),
        });
      }
    }

    accumulatedTexts.push(normalizeText(msgText));
  }

  const excludedNames = new Set((currentMatchedItems || []).map((m) => normalizeText(m.name)));
  for (const amb of currentAmbiguousMatches || []) {
    for (const v of amb.variants || []) {
      excludedNames.add(normalizeText(v.name));
    }
  }

  return Array.from(basketByName.values()).filter((it) => !excludedNames.has(normalizeText(it.name)));
}

function hasExactDistinguishingToken(queryNorm, scored) {
  const nums = queryNorm.match(/\d+/g) || [];
  if (nums.length === 0) return false;
  return scored[0].score > (scored[1]?.score || 0) + 5;
}

function extractMoneyNumbers(text = '') {
  const matches = String(text || '').match(/r\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|r\$\s*\d+(?:[.,]\d{1,2})?/gi) || [];
  return matches
    .map((m) => parsePriceValue(m))
    .filter((n) => typeof n === 'number' && Number.isFinite(n));
}

function approxMoneyMatch(a, b) {
  return Math.abs(Number(a || 0) - Number(b || 0)) <= 0.05;
}

/**
 * Validates an LLM reply against deterministic catalogPricing output.
 * Runs ONLY after a live API Platform reply; preserves faithful replies intact
 * and corrects hallucinated totals or omitted ambiguous variant choices.
 */
function reconcilePricingReply(reply = '', catalogPricing = null, { forceBuild = false } = {}) {
  const cleanReply = String(reply || '').trim();
  if ((!cleanReply && !forceBuild) || !catalogPricing) return cleanReply;

  const matched = Array.isArray(catalogPricing.matchedItems) ? catalogPricing.matchedItems : [];
  const ambiguous = Array.isArray(catalogPricing.ambiguousMatches) ? catalogPricing.ambiguousMatches : [];
  const carryOver = Array.isArray(catalogPricing.carryOverItems) ? catalogPricing.carryOverItems : [];
  const activeCart = Array.isArray(catalogPricing.activeCartItems) ? catalogPricing.activeCartItems : [];
  if (matched.length === 0 && ambiguous.length === 0) return cleanReply;
  if (catalogPricing.requiresPriceValidation && !forceBuild) return cleanReply;

  const replyMoney = extractMoneyNumbers(cleanReply);
  const allowedAmounts = new Set();
  for (const item of matched) {
    allowedAmounts.add(Number(item.unitPrice));
    allowedAmounts.add(Number(item.lineTotal));
    if (item.promoApplied) {
      if (item.standardUnitPrice) allowedAmounts.add(Number(item.standardUnitPrice));
      if (item.promoUnitPrice) allowedAmounts.add(Number(item.promoUnitPrice));
      if (item.discountCents) allowedAmounts.add(fromCents(item.discountCents));
    }
  }
  if (catalogPricing.discountCents) {
    allowedAmounts.add(fromCents(catalogPricing.discountCents));
  }
  for (const carry of carryOver) {
    allowedAmounts.add(Number(carry.unitPrice));
    allowedAmounts.add(Number(carry.lineTotal));
  }
  for (const act of activeCart) {
    allowedAmounts.add(Number(act.unitPrice));
    allowedAmounts.add(Number(act.lineTotal));
  }
  if (ambiguous.length === 0 && matched.length > 0) {
    allowedAmounts.add(Number(catalogPricing.productsSubtotal || 0));
    if (catalogPricing.activeCartSubtotalCents) {
      allowedAmounts.add(fromCents(catalogPricing.activeCartSubtotalCents));
    }
    if (catalogPricing.freight?.amount) allowedAmounts.add(Number(catalogPricing.freight.amount));
    if (catalogPricing.orderTotal) allowedAmounts.add(Number(catalogPricing.orderTotal));
  }
  for (const amb of ambiguous) {
    for (const v of (amb.variants || [])) {
      allowedAmounts.add(Number(v.unitPrice));
      allowedAmounts.add(Number(v.lineTotal));
    }
  }

  const allowedList = [...allowedAmounts].filter((n) => Number.isFinite(n) && n > 0);
  const hasBogusAmount = replyMoney.some((amt) => !allowedList.some((allowed) => approxMoneyMatch(amt, allowed)));

  const missingMatchedPrice = matched.some((m) =>
    !replyMoney.some((amt) => approxMoneyMatch(amt, m.hasExplicitQuantity ? m.lineTotal : m.unitPrice))
  );

  const missingAmbiguousVariant = ambiguous.some((amb) =>
    (amb.variants || []).some((v) => {
      const targetAmt = amb.hasExplicitQuantity ? v.lineTotal : v.unitPrice;
      return !replyMoney.some((amt) => approxMoneyMatch(amt, targetAmt));
    })
  );

  if (!forceBuild && !hasBogusAmount && !missingMatchedPrice && !missingAmbiguousVariant) {
    return cleanReply;
  }

  // Keep brief greeting prefix if the LLM started warmly
  const firstSentenceMatch = cleanReply.match(/^((?:ol[aá]|oi|bom dia|boa tarde|boa noite)[^.!?\n]{0,40}[!?])/i);
  const opener = firstSentenceMatch ? firstSentenceMatch[1].trim() : '';

  const lines = [];
  if (opener) lines.push(opener);
  if (matched.length > 0) {
    for (const item of matched) {
      if (item.hasExplicitQuantity) {
        lines.push(`• ${item.quantity}x ${item.name}: ${formatBrl(item.lineTotal)}`);
      } else {
        lines.push(`• ${item.name}: ${formatBrl(item.unitPrice)}/${item.unitLabel}`);
      }
    }
  }

  if (ambiguous.length > 0) {
    for (const amb of ambiguous) {
      const opts = (amb.variants || [])
        .map((v) => `${v.name}: ${formatBrl(amb.hasExplicitQuantity ? v.lineTotal : v.unitPrice)}`)
        .join(' | ');
      lines.push(`• Para ${amb.hasExplicitQuantity ? `${amb.requestedQuantity}x ` : ''}${amb.query}, temos: ${opts}.`);
    }
    lines.push('Qual opção você prefere para eu fechar o valor certinho pra você?');
  } else if (matched.some((m) => m.hasExplicitQuantity)) {
    lines.push(`Subtotal dos produtos: ${formatBrl(catalogPricing.productsSubtotal)}.`);
    if (catalogPricing.freight?.amount) {
      lines.push(`Com frete estimado (${catalogPricing.freight.pctApplied}%): ${formatBrl(catalogPricing.orderTotal)}.`);
    }
    lines.push('Prefere entrega ou retirada na loja?');
  }

  return lines.join('\n').trim() || cleanReply;
}

module.exports = {
  normalizeText,
  parsePriceValue,
  toCents,
  fromCents,
  formatCentsBrl,
  computeLineTotalCents,
  formatBrl,
  inferUnitMultiplier,
  parseCatalogFromText,
  mergeCatalogSources,
  parseFreightRule,
  calculateDeterministicFreight,
  analyzeMessagePricing,
  reconcilePricingReply,
};
