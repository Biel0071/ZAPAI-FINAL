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

function inferUnitMultiplier(unitStr = '', itemName = '') {
  const rawUnit = String(unitStr || '').trim();
  const combined = normalizeText(`${rawUnit} ${itemName}`);

  if (/\b(milheiro|milheiros|1000\s*un|1000\s*unidades|p\/\s*mil|por\s*mil)\b/i.test(combined)) {
    return { unitLabel: 'milheiro', multiplierBase: 1000 };
  }
  if (/\b(centena|centenas|100\s*un|100\s*unidades|p\/\s*100|cada\s*100)\b/i.test(combined)) {
    return { unitLabel: '100 un', multiplierBase: 100 };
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

function mergeCatalogSources({ dbProducts = [], agent = {}, store = {} } = {}) {
  const merged = [];
  const byNormName = new Map();

  const textSources = [
    agent?.products,
    store?.products,
    store?.catalog_summary,
    agent?.personality,
    agent?.prompt,
    agent?.rules,
    agent?.faq,
    store?.knowledge,
  ].filter((v) => typeof v === 'string' && v.trim().length > 0);

  const textItems = [];
  for (const src of textSources) {
    for (const item of parseCatalogFromText(src)) {
      textItems.push(item);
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
      const price = Number(prod.price || 0);
      if (!Number.isFinite(price) || price <= 0) continue;
      const normName = normalizeText(prod.name);
      const textHint = textByNorm.get(normName);
      const { unitLabel, multiplierBase } = inferUnitMultiplier(
        prod.unit || prod.description || textHint?.unitLabel || '',
        prod.name
      );

      const priceRatio = textHint?.price > 0 ? Math.min(price, textHint.price) / Math.max(price, textHint.price) : 0;
      const canInheritTextUnit = Boolean(
        textHint &&
        textHint.multiplierBase > 1 &&
        (!prod.unit || /^un(?:idade)?s?$/i.test(String(prod.unit).trim())) &&
        priceRatio >= 0.35
      );

      const entry = {
        id: prod.id || null,
        name: String(prod.name).trim(),
        normName,
        price: Number(price.toFixed(2)),
        unitLabel: multiplierBase > 1 ? unitLabel : (canInheritTextUnit ? textHint.unitLabel : unitLabel),
        multiplierBase: multiplierBase > 1 ? multiplierBase : (canInheritTextUnit ? textHint.multiplierBase : 1),
        category: prod.category || null,
        stock: Number(prod.stock || 0),
        source: 'db',
      };
      if (!byNormName.has(normName)) {
        byNormName.set(normName, entry);
        merged.push(entry);
      }
    }
  }

  for (const t of textItems) {
    if (!byNormName.has(t.normName)) {
      byNormName.set(t.normName, t);
      merged.push(t);
    }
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
  'parcela', 'parcelamento', 'parcelado', 'vezes', 'juros', 'desconto', 'nota', 'fiscal',
  'garantia', 'tempo', 'mercado', 'anos', 'catalogo', 'tabela', 'produtos', 'itens',
  'materiais', 'material', 'foto', 'fotos', 'imagem', 'imagens', 'video', 'videos',
  'atendente', 'humano', 'humana', 'pessoa', 'vendedor', 'ajuda', 'duvida', 'informacao',
  'pedido', 'ficha', 'cadastro', 'dados', 'confirmar', 'confirmo', 'fechar', 'combinado',
  'total', 'soma', 'somando', 'disso', 'desse', 'dessa', 'dele', 'dela', 'deles', 'delas',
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
  const leadingPreambleRegex = /^(?:e\s+se(?:\s+eu)?|se(?:\s+eu)?|ola|oi|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem|tudo\s+certo|como\s+vai|tambem|tbm|agora|entao|por\s+favor|pfv|pode|posso|me\s+ver|me\s+ve|me\s+passa|me\s+diz|me\s+fala|me\s+ajuda|ver|saber|calcular|quero|queria|gostaria(?:\s+de)?|preciso(?:\s+de)?|pedir|comprar|cotar|orcamento(?:\s+de)?|troca\s+(?:para|pra)|muda\s+(?:para|pra)|altera\s+(?:para|pra)|soma(?:\s+com)?|junto(?:\s+com)?|adiciona|coloca|inclui|bota|manda|mais(?=\s+(?:\d|um\b|uma\b|dois\b|duas\b|tres\b|quatro\b|cinco\b|seis\b|sete\b|oito\b|nove\b|dez\b|o\b|os\b|a\b|as\b|de\b))|quanto\s+(?:custa|custam|fica|ficam|sai|saem|e)|qual(?:\s+o)?\s+(?:valor|preco)(?:\s+d[eoa]s?)?|voces\s+(?:tem|vendem)|vcs\s+(?:tem|vendem)|tem|os|as|o|a|uns|umas)\s+/i;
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

  // Strip trailing question clauses like "quais tijolos tem?" attached after comma already split, or inline
  let quantity = 1;
  let hasExplicitQuantity = false;
  let explicitMultiplier = 1;

  // 1. "<N> mil" / "<N> milheiro(s)"
  const milMatch = text.match(/^(\d+(?:[.,]\d+)?)\s*(?:mil|milheiros?)\b\s*(?:de\s+)?(.+)$/i);
  if (milMatch) {
    quantity = parseFloat(milMatch[1].replace(',', '.')) || 1;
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
        /^(\d+(?:[.,]\d+)?)\s*(?:(sacos?|unidades?|un|pecas?|metros?|m3|m2|caminhoes|caminhao|caixas?|latas?|baldes?|tubos?|barras?|fardos?)\b)?\s*(?:de\s+)?(.+)$/i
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
        const wordNums = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
        const wMatch = text.match(/^(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:(sacos?|unidades?|un|pecas?|caminhoes|caminhao|caixas?|fardos?)\s+)?(?:de\s+)?(.+)$/i);
        if (wMatch) {
          quantity = wordNums[wMatch[1].toLowerCase()] || 1;
          hasExplicitQuantity = true;
          text = wMatch[3].trim();
        }
      }
    }
  }

  return {
    quantity,
    hasExplicitQuantity,
    explicitMultiplier,
    queryNorm: text.replace(/\?+$/g, '').trim(),
  };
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

function analyzeMessagePricing({ message = '', history = [], dbProducts = [], agent = {}, store = {} } = {}) {
  const catalog = mergeCatalogSources({ dbProducts, agent, store });
  const freightRule = parseFreightRule({ agent, store });
  const normMessage = normalizeText(message);

  const emptyResult = {
    catalogCount: catalog.length,
    catalog,
    freightRule,
    matchedItems: [],
    ambiguousMatches: [],
    missingItems: [],
    productsSubtotal: 0,
    freight: null,
    orderTotal: 0,
    isUnknownCatalogRequest: false,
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
        // Prefer products whose family noun appeared most recently in current clauses or conversation history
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

  for (let clauseIdx = 0; clauseIdx < clauses.length; clauseIdx++) {
    const clause = clauses[clauseIdx];
    // Skip purely informational sub-clauses like "quais tijolos tem" if another clause matched or treat as list query
    const parsedClause = parseClauseQuantityAndQuery(clause);
    const { quantity, hasExplicitQuantity, explicitMultiplier } = parsedClause;
    let queryNorm = parsedClause.queryNorm;
    if (queryNorm) {
      const priorClausesText = clauses.slice(0, clauseIdx).join(' ');
      const contextExpanded = inferContextNounForNumQuery(queryNorm, priorClausesText);
      if (contextExpanded) queryNorm = contextExpanded;
    }
    if (!queryNorm || isInformationalOrChannelQuery(queryNorm)) continue;

    // Score against every catalog item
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

    // If multiple distinct variants tie (e.g. "50 tijolos" matching 8/9/12 furos, or "quais tijolos tem?")
    if ((tiedTop.length > 1 || (isVariantListQuestion && scored.length > 1)) && !hasExactDistinguishingToken(queryNorm, scored)) {
      const variants = (isVariantListQuestion ? scored : tiedTop).slice(0, 6).map(({ item }) => {
        const lineTotal = Number((((quantity * explicitMultiplier) / item.multiplierBase) * item.price).toFixed(2));
        return {
          name: item.name,
          unitPrice: item.price,
          unitLabel: item.unitLabel,
          multiplierBase: item.multiplierBase,
          requestedQuantity: quantity * explicitMultiplier,
          lineTotal,
        };
      });
      const sig = variants.map((v) => v.name).sort().join('|');
      const existingAmbIdx = ambiguousMatches.findIndex((a) => a._sig === sig);
      if (existingAmbIdx >= 0) {
        if (hasExplicitQuantity && !ambiguousMatches[existingAmbIdx].hasExplicitQuantity) {
          ambiguousMatches[existingAmbIdx] = {
            _sig: sig,
            query: queryNorm,
            requestedQuantity: quantity * explicitMultiplier,
            hasExplicitQuantity,
            variants,
          };
        }
      } else {
        ambiguousMatches.push({
          _sig: sig,
          query: queryNorm,
          requestedQuantity: quantity * explicitMultiplier,
          hasExplicitQuantity,
          variants,
        });
      }
      continue;
    }

    const best = scored[0].item;
    const effectiveQuantity = quantity * explicitMultiplier;
    const lineTotal = Number(((effectiveQuantity / best.multiplierBase) * best.price).toFixed(2));

    matchedItems.push({
      id: best.id,
      name: best.name,
      unitPrice: best.price,
      unitLabel: best.unitLabel,
      multiplierBase: best.multiplierBase,
      quantity: effectiveQuantity,
      hasExplicitQuantity,
      lineTotal,
    });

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
          item.lineTotal = Number(((item.quantity / item.multiplierBase) * item.unitPrice).toFixed(2));
        }
      }
      ambiguousMatches.splice(i, 1);
    }
  }

  // Cross-turn follow-up quantity inheritance: e.g. user previously ordered "100 cimentos" or "200 tijolos" and now asks "e os cimentos quanto fica?" or "de 8 furos"
  if (matchedItems.some((m) => !m.hasExplicitQuantity) && Array.isArray(history) && history.length > 0) {
    const recentUserMsgs = history
      .filter((h) => h && h.role !== 'assistant' && h.from !== 'agent' && h.from !== 'bot' && !h.fromMe && !h.from_me)
      .slice(-10)
      .reverse();
    for (const item of matchedItems) {
      if (item.hasExplicitQuantity) continue;
      const itemFamilyTokens = extractTokens(normalizeText(item.name)).map(singularizePt).filter((t) => !/^\d+l?$/.test(t));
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
            item.lineTotal = Number(((item.quantity / item.multiplierBase) * item.unitPrice).toFixed(2));
            break;
          }
        }
        if (item.hasExplicitQuantity) break;
      }
    }
  }

  // Extract prior confirmed basket items from earlier conversation turns (100% store-agnostic)
  const carryOverItems = extractCarryOverBasket({
    history: historyList,
    catalog,
    currentMatchedItems: matchedItems,
    currentAmbiguousMatches: ambiguousMatches,
  });

  // If customer explicitly asks for combined total/summary ("quanto fica tudo?", "soma tudo", "fecha o pedido"), merge carry-over items into matchedItems
  const wantsCombinedTotal = /\b(tudo|soma|somando|total|ao\s+todo|junto|juntos|fechar|fecha|resumo|ficha|pedido\s+todo)\b/i.test(normMessage);
  if (wantsCombinedTotal && carryOverItems.length > 0 && ambiguousMatches.length === 0) {
    for (const carry of carryOverItems) {
      matchedItems.push({ ...carry });
    }
    carryOverItems.length = 0;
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

  const productsSubtotal = Number(matchedItems.reduce((acc, it) => acc + it.lineTotal, 0).toFixed(2));
  const freight = productsSubtotal > 0 && matchedItems.some((m) => m.hasExplicitQuantity)
    ? calculateDeterministicFreight(productsSubtotal, freightRule, normMessage)
    : null;
  const orderTotal = Number((productsSubtotal + (freight?.amount || 0)).toFixed(2));
  const isUnknownCatalogRequest = missingItems.length > 0 && matchedItems.length === 0 && ambiguousMatches.length === 0;

  const promptBlocks = [];
  if (matchedItems.length > 0 || ambiguousMatches.length > 0) {
    const lines = ['[CÁLCULO VERIFICADO DO CATÁLOGO DA LOJA — USE APENAS OS RESULTADOS FINAIS, SEM EXIBIR CONTAS]'];
    for (const item of matchedItems) {
      lines.push(
        `- ${item.name}: preço base ${formatBrl(item.unitPrice)}/${item.unitLabel}` +
        (item.hasExplicitQuantity ? ` -> ${item.quantity} un = ${formatBrl(item.lineTotal)}` : '')
      );
    }
    if (matchedItems.length > 0 && matchedItems.some((m) => m.hasExplicitQuantity)) {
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
          `  • ${v.name}: ${formatBrl(v.unitPrice)}/${v.unitLabel}` +
          (amb.hasExplicitQuantity ? ` -> ${amb.requestedQuantity} un = ${formatBrl(v.lineTotal)}` : '')
        );
      }
      lines.push('  (Apresente as opções acima ao cliente e pergunte qual modelo ele prefere, sem chutar preços.)');
    }
    if (carryOverItems.length > 0) {
      const carryText = carryOverItems
        .map((c) => `${c.quantity}x ${c.name} (${formatBrl(c.lineTotal)})`)
        .join(', ');
      lines.push(`- Itens anteriores já escolhidos pelo cliente na conversa (MANTENHA em mente sem alterar quantidade): ${carryText}.`);
    }
    promptBlocks.push(lines.join('\n'));
  } else if (carryOverItems.length > 0 && hasCommercialPurchaseIntent(normMessage)) {
    const carryLines = carryOverItems.map(
      (c) => `- ${c.quantity}x ${c.name}: ${formatBrl(c.lineTotal)}`
    );
    promptBlocks.push(['[ITENS JÁ ANOTADOS ANTERIORMENTE NESTA CONVERSA]', ...carryLines].join('\n'));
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
    missingItems,
    productsSubtotal,
    freight,
    orderTotal,
    isUnknownCatalogRequest,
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
  if (matched.length === 0 && ambiguous.length === 0) return cleanReply;

  const replyMoney = extractMoneyNumbers(cleanReply);
  const allowedAmounts = new Set();
  for (const item of matched) {
    allowedAmounts.add(Number(item.unitPrice));
    allowedAmounts.add(Number(item.lineTotal));
  }
  for (const carry of carryOver) {
    allowedAmounts.add(Number(carry.unitPrice));
    allowedAmounts.add(Number(carry.lineTotal));
  }
  if (ambiguous.length === 0 && matched.length > 0) {
    allowedAmounts.add(Number(catalogPricing.productsSubtotal || 0));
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
  formatBrl,
  inferUnitMultiplier,
  parseCatalogFromText,
  mergeCatalogSources,
  parseFreightRule,
  calculateDeterministicFreight,
  analyzeMessagePricing,
  reconcilePricingReply,
};
