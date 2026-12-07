/**
 * Universal Product Brain — ZAPAI ENTERPRISE
 * 
 * Segment-agnostic intelligence for catalogs, products, technical knowledge,
 * semantic search, cross-selling, and catalog gaps detection.
 *
 * Supports:
 * - Building materials, fashion/apparel, electronics, automotive, windows/doors (esquadrias),
 *   furniture, tools, cosmetics, food/beverage, services, custom items.
 */

const { query } = require('../src/infrastructure/config/database');

// Universal Synonym & Vocabulary Map
const SYNONYMS = {
  // Building materials
  cimento: ['cpii', 'cp ii', 'cp2', 'portland', 'massa', 'concreto', 'argamassa'],
  tijolo: ['tijolos', 'bloco', 'blocos', 'alvenaria', 'ceramica', 'cerâmico', 'tijoleira'],
  areia: ['areia fina', 'areia grossa', 'areia media', 'agregado'],
  brita: ['pedra britada', 'pedrisco', 'brita 1', 'brita 0', 'brita 2'],
  telha: ['telhas', 'cobertura', 'colonial', 'fibrocimento', 'americana', 'esmaltada'],
  churrasqueira: ['churrasqueiras', 'trio', 'pre-moldada', 'fogão a lenha', 'forno'],
  caixa_dagua: ['caixa d agua', 'caixa dágua', 'tanque', 'reservatorio', '1000l', '500l'],

  // Fashion / Apparel
  calca: ['calça', 'jeans', 'pant', 'calcas', 'sarja', 'jogger'],
  camiseta: ['camisa', 't-shirt', 'regata', 'polo', 'baby look', 'manga curta'],
  vestido: ['vestidos', 'tubinho', 'longo', 'estampado', 'midi'],
  calcado: ['sapato', 'tenis', 'tênis', 'sandalia', 'sandália', 'bota', 'chinelo'],

  // Electronics
  celular: ['smartphone', 'telefone', 'iphone', 'galaxy', 'xiaomi', 'aparelho'],
  carregador: ['fonte', 'cabo', 'usb-c', 'lightning', 'turbo', 'carregamento'],
  fone: ['headset', 'fone de ouvido', 'airpods', 'bluetooth', 'fone sem fio'],

  // Esquadrias (Doors & Windows)
  janela: ['janelas', 'esquadria', 'vitrô', 'veneziana', 'blindex', 'vidro temperado', 'aluminio'],
  porta: ['portas', 'portao', 'folha', 'porta de correr', 'pivotante', 'madeira', 'aluminio']
};

// Cross-Sell Complementary Matrix
const COMPLEMENTARY_MAP = {
  // Building
  tijolo: [
    { query: 'cimento', reason: 'Assentamento de alvenaria', priority: 1 },
    { query: 'areia', reason: 'Argamassa para assentamento', priority: 2 },
    { query: 'argamassa', reason: 'Fixação e acabamento', priority: 3 }
  ],
  cimento: [
    { query: 'areia', reason: 'Preparo de concreto e reboco', priority: 1 },
    { query: 'brita', reason: 'Concretagem estrutural', priority: 2 }
  ],
  churrasqueira: [
    { query: 'grelha', reason: 'Acessório de reposição ou adicional', priority: 1 },
    { query: 'duto', reason: 'Prolongador de chaminé', priority: 2 }
  ],

  // Fashion
  calca: [
    { query: 'cinto', reason: 'Acessório complementar', priority: 1 },
    { query: 'camiseta', reason: 'Composição de look completo', priority: 2 }
  ],
  vestido: [
    { query: 'sandalia', reason: 'Combinação de calçado', priority: 1 }
  ],

  // Electronics
  celular: [
    { query: 'capinha', reason: 'Proteção contra quedas', priority: 1 },
    { query: 'pelicula', reason: 'Proteção de tela', priority: 2 },
    { query: 'carregador', reason: 'Fonte de carregamento rápido', priority: 3 }
  ],

  // Esquadrias
  janela: [
    { query: 'fechadura', reason: 'Tranca e segurança', priority: 1 },
    { query: 'persiana', reason: 'Controle de luminosidade integrado', priority: 2 }
  ],
  porta: [
    { query: 'puxador', reason: 'Puxador inox ou acabamento premium', priority: 1 },
    { query: 'fechadura', reason: 'Fechadura digital ou mecânica', priority: 2 }
  ]
};

class ProductBrain {
  /**
   * Normalizes search string (lowercase, unaccent, strip special chars)
   */
  normalizeText(str = '') {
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
      .replace(/[^\w\s\d.,-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Extracts dimension, capacity and unit tokens from user query
   */
  extractAttributes(queryStr = '') {
    const raw = this.normalizeText(queryStr);
    const attributes = {
      dimensions: null,
      capacity: null,
      weight: null,
      holes: null,
      color: null,
      size: null
    };

    // Dimension like 9x19x29 or 11.5x19x29 or 9x19x19
    const dimMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)(?:\s*x\s*(\d+(?:[.,]\d+)?))?/);
    if (dimMatch) {
      attributes.dimensions = dimMatch[0].replace(/\s+/g, '');
    }

    // Capacity like 1000l, 500 litros
    const capMatch = raw.match(/(\d+)\s*(?:l|litros|lt)/);
    if (capMatch) {
      attributes.capacity = `${capMatch[1]}L`;
    }

    // Weight like 50kg, 25 kg
    const weightMatch = raw.match(/(\d+)\s*(?:kg|quilos|kilos)/);
    if (weightMatch) {
      attributes.weight = `${weightMatch[1]}kg`;
    }

    // Holes like 8 furos, 9 furos, 12 furos, 14 furos
    const holesMatch = raw.match(/(\d+)\s*furos?/);
    if (holesMatch) {
      attributes.holes = `${holesMatch[1]} furos`;
    }

    // Clothing size like P, M, G, GG, 38, 40, 42
    const sizeMatch = raw.match(/\b(tamanho|tam\.?)\s*(pp|p|m|g|gg|xg|\d{2})\b/);
    if (sizeMatch) {
      attributes.size = sizeMatch[2].toUpperCase();
    }

    return attributes;
  }

  /**
   * Universal Semantic Product Search (supports both {companyId, queryText, storeId} and (queryText, companyId))
   */
  async searchProducts(opts = {}, maybeCompanyId = null) {
    let companyId = 'default';
    let storeId = null;
    let queryText = '';
    let category = null;
    let limit = 10;

    if (typeof opts === 'string') {
      queryText = opts;
      companyId = maybeCompanyId || 'default';
    } else if (opts && typeof opts === 'object') {
      companyId = opts.companyId || 'default';
      storeId = opts.storeId || opts.store_id || null;
      queryText = opts.queryText || opts.query || '';
      category = opts.category || null;
      limit = opts.limit || 10;
    }

    const norm = this.normalizeText(queryText);
    const attrs = this.extractAttributes(queryText);

    // Expand search terms with synonyms and constituent words
    const searchTerms = [norm];
    const words = norm.split(/\s+/).filter(w => w.length >= 3 && !['com', 'para', 'uma', 'dos', 'das'].includes(w));
    searchTerms.push(...words);

    for (const [key, list] of Object.entries(SYNONYMS)) {
      if (norm.includes(key) || list.some(syn => norm.includes(syn))) {
        searchTerms.push(key);
        searchTerms.push(...list);
      }
    }
    const uniqueTerms = Array.from(new Set(searchTerms)).filter(t => t.length > 2);

    // SQL query against products table with strict multi-tenant and store scoping
    let sql = `
      SELECT id, company_id, store_id, code, name, description, price, category, stock, images,
             whatsapp_url, promotions, condition, shipping, created_at
      FROM products
      WHERE company_id = $1
    `;
    const params = [companyId];

    if (storeId) {
      params.push(storeId);
      sql += ` AND store_id = $${params.length}`;
    }

    if (category) {
      params.push(category);
      sql += ` AND category = $${params.length}`;
    }

    const res = await query(sql, params);
    const allProducts = res.rows;

    // Rank products by semantic match score
    const scored = allProducts.map(prod => {
      let score = 0;
      const prodNameNorm = this.normalizeText(prod.name);
      const prodDescNorm = this.normalizeText(prod.description);
      const prodCatNorm = this.normalizeText(prod.category);
      const combined = `${prodNameNorm} ${prodDescNorm} ${prodCatNorm}`;

      // Exact phrase match
      if (prodNameNorm.includes(norm)) score += 50;
      else if (combined.includes(norm)) score += 30;

      // Term matches
      for (const term of uniqueTerms) {
        if (prodNameNorm.includes(term)) score += 15;
        else if (combined.includes(term)) score += 8;
      }

      // Attribute alignment
      if (attrs.dimensions && combined.includes(attrs.dimensions)) score += 35;
      if (attrs.capacity && combined.includes(this.normalizeText(attrs.capacity))) score += 45;
      if (attrs.weight && combined.includes(this.normalizeText(attrs.weight))) score += 30;
      if (attrs.holes && combined.includes(attrs.holes)) score += 35;
      if (attrs.size && combined.includes(attrs.size.toLowerCase())) score += 25;

      // First query word match boost
      const firstWord = norm.split(' ')[0];
      if (firstWord && firstWord.length >= 4 && prodNameNorm.startsWith(firstWord)) {
        score += 30;
      }

      // Stock availability boost
      if (Number(prod.stock || 0) > 0) score += 5;

      const numPrice = Number(prod.price || 0);
      return {
        ...prod,
        price: numPrice,
        pixPrice: Number((numPrice * 0.95).toFixed(2)),
        matchScore: score
      };
    });

    // Filter matches and sort by score descending
    const matches = scored
      .filter(p => p.matchScore > 10)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, limit);

    return {
      query: queryText,
      normalizedQuery: norm,
      detectedAttributes: attrs,
      totalFound: matches.length,
      products: matches
    };
  }

  /**
   * Retrieves real catalog items for a store/company
   * STRICT GUARANTEE: Never mixes companies, never falls back to hardcoded fake products.
   */
  async getStoreCatalog({ companyId = 'default', storeId = null, category = null, limit = 20 } = {}) {
    try {
      let sql = `
        SELECT id, company_id, store_id, code, name, description, price, category, stock, condition, shipping, images 
        FROM products 
        WHERE company_id = $1
      `;
      const params = [companyId];
      if (storeId) {
        params.push(storeId);
        sql += ` AND store_id = $${params.length}`;
      }
      if (category) {
        params.push(category);
        sql += ` AND category = $${params.length}`;
      }
      sql += ` ORDER BY price DESC LIMIT $${params.length + 1}`;
      params.push(limit);

      const res = await query(sql, params);
      if (res.rows && res.rows.length > 0) {
        return res.rows.map(p => ({
          ...p,
          price: Number(p.price || 0),
          pixPrice: Number((Number(p.price || 0) * 0.95).toFixed(2))
        }));
      }
    } catch (_) {}

    // Strictly returns empty list if store has no products; never invents fake demo products!
    return [];
  }

  /**
   * Returns a complete catalog summary with category clustering and highlights
   */
  async getStoreCatalogSummary({ companyId = 'default', storeId = null } = {}) {
    const products = await this.getStoreCatalog({ companyId, storeId, limit: 100 });
    if (!products || products.length === 0) {
      return {
        hasProducts: false,
        total: 0,
        categories: [],
        products: []
      };
    }

    const catMap = new Map();
    for (const p of products) {
      const cat = p.category || 'Geral';
      if (!catMap.has(cat)) {
        catMap.set(cat, []);
      }
      catMap.get(cat).push(p);
    }

    const categories = [];
    for (const [catName, prods] of catMap.entries()) {
      categories.push({
        name: catName,
        count: prods.length,
        highlights: prods.slice(0, 3)
      });
    }

    return {
      hasProducts: true,
      total: products.length,
      categories,
      products
    };
  }

  /**
   * Formats a professional WhatsApp catalog overview from real store records
   */
  async formatStoreCatalogResponse({ companyId = 'default', storeId = null, storeName = 'Nossa Loja', category = null } = {}) {
    const summary = await this.getStoreCatalogSummary({ companyId, storeId });
    if (!summary.hasProducts) {
      return `No momento, ainda não temos produtos cadastrados no catálogo oficial da *${storeName}*. Se você precisar de um item específico, me informe o que procura para eu verificar a disponibilidade diretamente com nossa equipe!`;
    }

    if (summary.total <= 8) {
      let msg = `Aqui na *${storeName}*, trabalhamos com produtos selecionados de alta qualidade! Confira nossos principais itens disponíveis no catálogo:\n\n`;
      summary.products.forEach(p => {
        const priceStr = p.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const pixStr = p.pixPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        msg += `📦 *${p.name}*\n   💰 ${priceStr} | ⚡ *${pixStr} no PIX*\n`;
      });
      msg += `\nQual desses itens você gostaria de incluir no seu orçamento ou deseja consultar mais detalhes?`;
      return msg;
    }

    let msg = `Temos uma linha completa e especializada com ${summary.total} itens aqui na *${storeName}*! Nossos principais departamentos são:\n\n`;
    summary.categories.forEach(cat => {
      msg += `📂 *${cat.name}* (${cat.count} ${cat.count === 1 ? 'item' : 'itens'}):\n`;
      cat.highlights.forEach(h => {
        const pixStr = h.pixPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        msg += `   • ${h.name} — *${pixStr} no PIX*\n`;
      });
      msg += `\n`;
    });
    msg += `Você pode me dizer qual produto ou categoria você deseja consultar para eu te passar todas as especificações e o melhor orçamento!`;
    return msg;
  }

  /**
   * Explains technical details, applications and complementary items
   */
  async getProductDetails({ companyId = 'default', productId }) {
    const res = await query('SELECT * FROM products WHERE id = $1 AND company_id = $2', [productId, companyId]);
    if (res.rowCount === 0) return null;

    const prod = res.rows[0];
    const nameNorm = this.normalizeText(prod.name);

    // Find complementary recommendations
    const complementaries = [];
    for (const [key, items] of Object.entries(COMPLEMENTARY_MAP)) {
      if (nameNorm.includes(key)) {
        for (const item of items) {
          const compSearch = await this.searchProducts({ companyId, queryText: item.query, limit: 2 });
          if (compSearch.products.length > 0) {
            complementaries.push({
              reason: item.reason,
              suggestedProduct: compSearch.products[0]
            });
          }
        }
      }
    }

    // Technical specifications breakdown
    const specs = {
      sku: prod.code,
      name: prod.name,
      price: Number(prod.price),
      pixPrice: Number((Number(prod.price) * 0.95).toFixed(2)), // 5% PIX incentive
      category: prod.category,
      stock: Number(prod.stock || 0),
      inStock: Number(prod.stock || 0) > 0,
      condition: prod.condition || 'Novo',
      shipping: prod.shipping || 'Pronta Entrega / Frete sob consulta',
      images: Array.isArray(prod.images) ? prod.images : [],
      complementaries
    };

    return specs;
  }

  /**
   * Alias for getProductDetails returning technical specifications
   */
  async getProductTechnicalDetails(opts) {
    const details = await this.getProductDetails(opts);
    if (!details) return null;
    return {
      specs: {
        categoria: details.category,
        sku: details.sku,
        condicao: details.condition,
        estoque: details.stock,
        frete: details.shipping
      },
      ...details
    };
  }

  /**
   * Returns complementary products for cross-selling
   */
  async getComplementaryProducts({ companyId = 'default', productId }) {
    const details = await this.getProductDetails({ companyId, productId });
    if (!details || !Array.isArray(details.complementaries)) return [];
    return details.complementaries.map(c => ({
      ...c.suggestedProduct,
      reason: c.reason
    }));
  }

  /**
   * Generates a WhatsApp product card payload ready for Baileys transmission
   */
  async formatWhatsAppProductMessage({ companyId = 'default', productId }) {
    const details = await this.getProductDetails({ companyId, productId });
    if (!details) return null;

    const priceFormatted = details.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const pixFormatted = details.pixPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    let caption = `📦 *${details.name}*\n`;
    caption += `🏷️ Código/SKU: \`${details.sku}\`\n`;
    caption += `💰 Preço Oficial: *${priceFormatted}*\n`;
    caption += `⚡ *No PIX (5% OFF): ${pixFormatted}*\n`;
    caption += `📦 Estoque: ${details.inStock ? 'Disponível a pronta entrega' : 'Sob encomenda / Aguardando reposição'}\n`;
    caption += `🚚 Frete: ${details.shipping}\n`;

    if (details.complementaries.length > 0) {
      caption += `\n💡 *Geralmente comprado junto:*\n`;
      details.complementaries.slice(0, 2).forEach(c => {
        caption += `• ${c.suggestedProduct.name} (${c.reason})\n`;
      });
    }

    caption += `\n_Posso adicionar este item ao seu orçamento?_`;

    return {
      productId: details.sku,
      title: details.name,
      caption,
      text: caption,
      imageUrl: details.images?.[0]?.url || details.images?.[0] || null,
      price: details.price,
      pixPrice: details.pixPrice
    };
  }

  /**
   * Continuously analyzes catalog gaps (queries with no stock or missing attributes)
   */
  async recordCatalogGap({ companyId = 'default', term, category, clientPhone = null }) {
    const res = await query(`
      INSERT INTO company_official_knowledge (
        company_id, category, key, title, content, raw_text, tags, is_active, created_at, updated_at
      )
      VALUES (
        $1, 'catalog_gap', $2, $3, $4, $5, $6, true, NOW(), NOW()
      )
      ON CONFLICT (company_id, key) DO UPDATE
      SET updated_at = NOW(),
          content = jsonb_set(
            company_official_knowledge.content,
            '{frequency}',
            to_jsonb(COALESCE((company_official_knowledge.content->>'frequency')::int, 1) + 1)
          )
      RETURNING *
    `, [
      companyId,
      `gap_${this.normalizeText(term).replace(/\s+/g, '_')}`,
      `Lacuna de Catálogo: "${term}"`,
      JSON.stringify({ term, category, frequency: 1, lastRequestedAt: new Date().toISOString(), clientPhone }),
      `Cliente buscou pelo item ou especificação "${term}" mas o produto não possui estoque ou cadastro completo.`,
      ['gap', 'catalogo', 'demanda', category || 'geral']
    ]);
    return res.rows[0];
  }
}

module.exports = new ProductBrain();
