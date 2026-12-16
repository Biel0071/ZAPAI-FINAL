const productRepository = require('../../data/repositories/productRepository');
const sessionManager = require('../../../services/sessionManager');
const { clearFastCache } = require('../middleware/fastCache');

// Authentic store catalog items from Depósito Vista Alegre (+55 31 9367-2075)
// Exactly 19 authentic items matching WhatsApp Business / WhatsApp Web catalog
const CORE_STORE_PRODUCTS = [
  {
    id: 'prod_bloco_10_100un',
    code: 'BLOC-10-100',
    name: 'BLOCO 10 - 100 UN',
    description: 'Bloco de concreto estrutural 10 (fardo com 100 unidades). Alta resistência à compressão.',
    price: 134.99,
    category: 'Tijolos & Blocos',
    stock: 150,
    images: ['/assets/catalog/bloco_10_100un.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega com caminhão próprio',
  },
  {
    id: 'prod_argamassa_ac3',
    code: 'ARG-AC3-20',
    name: 'ARGAMASSA - AC3',
    description: 'Argamassa colante DVG Precon AC-III 20kg para porcelanatos e fachadas.',
    price: 19.90,
    category: 'Cimento & Argamassa',
    stock: 250,
    images: ['/assets/catalog/argamassa_ac3.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_argamassa_ac2',
    code: 'ARG-AC2-20',
    name: 'ARGAMASSA - AC2',
    description: 'Argamassa colante DVG Precon AC-II 20kg para áreas internas e externas.',
    price: 16.90,
    category: 'Cimento & Argamassa',
    stock: 200,
    images: ['/assets/catalog/argamassa_ac2.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_argamassa_ac1',
    code: 'ARG-AC1-20',
    name: 'ARGAMASSA - AC1',
    description: 'Argamassa colante DVG Precon AC-I 20kg para ambientes internos.',
    price: 14.80,
    category: 'Cimento & Argamassa',
    stock: 200,
    images: ['/assets/catalog/argamassa_ac1.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_caminhao_areia_9m3',
    code: 'CAM-AREIA-9M3',
    name: 'CAMINHÃO DE AREIA - 9M³',
    description: 'Carga fechada de caminhão basculante com 9 metros cúbicos de areia média lavada.',
    price: 700.00,
    category: 'Agregados & Areia',
    stock: 30,
    images: ['/assets/catalog/caminhao_areia.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Carga completa 9m³',
  },
  {
    id: 'prod_areia_m3',
    code: 'AREIA-M3',
    name: 'AREIA - M³',
    description: 'Metro cúbico (m³) de areia média lavada limpa para concreto e reboco.',
    price: 100.00,
    category: 'Agregados & Areia',
    stock: 90,
    images: ['/assets/catalog/areia_m3.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_caminhao_brita_8m3',
    code: 'CAM-BRI-8M3',
    name: 'CAMINHÃO BRITA - 8M³',
    description: 'Carga fechada de brita nº 1 granítica (8 metros cúbicos) em basculante.',
    price: 850.00,
    category: 'Agregados & Areia',
    stock: 25,
    images: ['/assets/catalog/caminhao_brita.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Descarga direta basculante',
  },
  {
    id: 'prod_tijolo_12_furos',
    code: 'TIJ-12F',
    name: 'TIJOLO 12 FUROS',
    description: 'Milheiro de tijolo cerâmico 12 furos estrutural e vedação de primeira linha.',
    price: 900.00,
    category: 'Tijolos & Blocos',
    stock: 3500,
    images: ['/assets/catalog/tijolo_12_furos.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_tijolo_9_furos',
    code: 'TIJ-9F',
    name: 'TIJOLO 9 FUROS',
    description: 'Milheiro de tijolo cerâmico 9 furos paletizado de primeira queima.',
    price: 850.00,
    category: 'Tijolos & Blocos',
    stock: 25,
    images: ['/assets/catalog/tijolo_9_furos.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Descarga no canteiro de obras',
  },
  {
    id: 'prod_tijolo_8_furos',
    code: 'TIJ-8F',
    name: 'TIJOLO 8 FUROS',
    description: 'Milheiro de tijolo cerâmico 8 furos tradicional para fechamento e alvenaria.',
    price: 780.00,
    category: 'Tijolos & Blocos',
    stock: 4000,
    images: ['/assets/catalog/tijolo_8_furos.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_telha_fibrocimento_244',
    code: 'TEL-FIB-244',
    name: 'TELHA FIBROCIMENTO 2,44 x 1,10m',
    description: 'Telha ondulada 6mm sem amianto, alta durabilidade e proteção térmica.',
    price: 58.00,
    category: 'Coberturas & Telhas',
    stock: 180,
    images: ['/assets/catalog/telha_fibro.jpg'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_telhas_ceramica',
    code: 'TEL-CER',
    name: 'TELHAS CERÂMICA',
    description: 'Telha cerâmica colonial/romana esmaltada de alto encaixe e acabamento impecável.',
    price: 3.20,
    category: 'Coberturas & Telhas',
    stock: 2500,
    images: ['/assets/catalog/telhas_ceramica.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_caixa_10000l',
    code: 'CX-10000',
    name: 'CAIXA - 10.000L',
    description: 'Reservatório de 10.000 Litros em polietileno virgem de alta resistência.',
    price: 2999.77,
    category: "Caixas d'Água",
    stock: 5,
    images: ['/assets/catalog/caixa_10000l.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Super capacidade',
  },
  {
    id: 'prod_caixa_5000l',
    code: 'CX-5000',
    name: 'CAIXA - 5000L',
    description: "Caixa d'água Fortlev 5.000 Litros em polietileno virgem estrutural com tampa de encaixe rápido.",
    price: 1699.85,
    category: "Caixas d'Água",
    stock: 12,
    images: ['/assets/catalog/caixa_5000l.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Entrega rápida com caminhão próprio',
  },
  {
    id: 'prod_caixa_2000l',
    code: 'CX-2000',
    name: 'CAIXA - 2000L',
    description: "Caixa d'água Fortlev 2.000 Litros polietileno virgem com proteção UV.",
    price: 499.87,
    category: "Caixas d'Água",
    stock: 18,
    images: ['/assets/catalog/caixa_2000l.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_caixa_1000l',
    code: 'CX-1000',
    name: 'CAIXA - 1000L',
    description: "Caixa d'água Fortlev 1.000 Litros residencial super reforçada.",
    price: 250.00,
    category: "Caixas d'Água",
    stock: 25,
    images: ['/assets/catalog/caixa_1000l.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_caixa_500l',
    code: 'CX-500',
    name: "CAIXA D'ÁGUA FORTLEV 500L",
    description: "Caixa d'Água 500 Litros Fortlev atóxica com tampa rosqueável.",
    price: 199.00,
    category: "Caixas d'Água",
    stock: 35,
    images: ['/assets/catalog/caixa_dagua.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Super compacta',
  },
  {
    id: 'prod_cimento_liz_cp4',
    code: 'CIM-LIZ-CP4',
    name: 'CIMENTO LIZ - CP4',
    description: 'Cimento Liz CP IV-32 RS secagem rápida (Saco 50kg) resistente a sulfatos.',
    price: 21.90,
    category: 'Cimento & Argamassa',
    stock: 400,
    images: ['/assets/catalog/cimento_liz.png'],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Pronta entrega',
  },
  {
    id: 'prod_churrasqueira_premoldada',
    code: 'CHURR-PRE',
    name: 'CHURRASQUEIRA - PRÉ-MOLDADA',
    description: 'Churrasqueira pré-moldada em concreto refratário c/ coifa e suporte de espetos.',
    price: 990.00,
    category: 'Churrasqueiras & Lazer',
    stock: 12,
    images: [
      '/assets/catalog/churrasqueira_premoldada.png',
      '/assets/catalog/churrasqueira_vermelha.jpg',
    ],
    whatsapp_url: 'https://wa.me/c/553193672075',
    condition: 'Novo',
    shipping: 'Entrega programada',
  },
];

async function getProducts(req, res) {
  try {
    const companyId = req.companyId || req.user?.companyId || 'default';
    const { category, search, limit, offset } = req.query;

    const products = await productRepository.listProducts({
      companyId,
      category,
      search,
      limit: parseInt(limit, 10) || 50,
      offset: parseInt(offset, 10) || 0,
    });

    return res.json({
      success: true,
      data: products,
      total: products.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Erro ao carregar lista de produtos',
    });
  }
}

async function getProductById(req, res) {
  try {
    const companyId = req.companyId || req.user?.companyId || 'default';
    const { id } = req.params;

    const product = await productRepository.getProductById(id, companyId);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Produto não encontrado' });
    }

    return res.json({ success: true, data: product });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function resolveTargetStoreIdForSession({ companyId = 'default', sessionId = 'main', storeId = null } = {}) {
  if (storeId) return String(storeId).trim();
  const { query } = require('../../infrastructure/config/database');
  try {
    const prof = (await query('SELECT store_id FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2 LIMIT 1', [companyId, sessionId])).rows[0];
    if (prof?.store_id) return String(prof.store_id).trim();
    const connAssign = (await query('SELECT store_id FROM connection_attendant_assignments WHERE company_id=$1 AND session_id=$2 AND store_id IS NOT NULL ORDER BY is_primary DESC, updated_at DESC LIMIT 1', [companyId, sessionId])).rows[0];
    if (connAssign?.store_id) return String(connAssign.store_id).trim();
    const storesRes = await query('SELECT id FROM ai_stores WHERE company_id=$1 ORDER BY created_at ASC LIMIT 2', [companyId]);
    if (storesRes.rows.length === 1) return String(storesRes.rows[0].id).trim();
  } catch (_) {}
  return null;
}

async function syncWhatsAppCatalogInternal({ companyId = 'default', sessionId = 'main', storeId = null, sock = null, forceClean = false, limit = 100, skipWebBridge = false } = {}) {
  let syncedCount = 0;
  let waFetched = 0;
  let catalogResult = null;
  const targetStoreId = await resolveTargetStoreIdForSession({ companyId, sessionId, storeId });

  if (forceClean && !targetStoreId) {
    try {
      await productRepository.deleteProductsByCompany(companyId);
    } catch (_) {}
  }

  // Attempt live WhatsApp Business sync if an active session exists
  let activeSock = sock;
  let sessionPhone = '553193672075';
  try {
    if (!activeSock) {
      const { activeSessions } = require('../../../services/whatsapp/state/registry');
      console.log('[ProductsController] Registry activeSessions keys:', Object.keys(activeSessions || {}));
      
      const targetSession = (activeSessions && (activeSessions[sessionId] || activeSessions['main'])) || null;
      if (targetSession?.sock) {
        activeSock = targetSession.sock;
        console.log('[ProductsController] Found activeSock from activeSessions registry');
      } else {
        const session = sessionManager.getSession(sessionId);
        if (session?.sock) {
          activeSock = session.sock;
          console.log('[ProductsController] Found activeSock from sessionManager.getSession');
        } else {
          const allSessions = sessionManager.listSessions ? sessionManager.listSessions() : [];
          for (const s of allSessions) {
            const loaded = sessionManager.getSession(s.sessionId || s.name);
            if (loaded?.sock) {
              activeSock = loaded.sock;
              console.log('[ProductsController] Found activeSock from listSessions:', s.sessionId || s.name);
              break;
            }
          }
        }
      }
    }

    if (activeSock?.user?.id) {
      sessionPhone = String(activeSock.user.id).split(':')[0].split('@')[0];
    }

    const hasGetCatalog = typeof activeSock?.getCatalog === 'function';
    const isReady = Boolean(activeSock && (activeSock.user?.id || activeSock.ws) && hasGetCatalog);
    console.log(`[ProductsController] activeSock check: isReady=${isReady}, hasGetCatalog=${hasGetCatalog}, user=${JSON.stringify(activeSock?.user)}`);

    if (isReady) {
      const bizJid = sessionPhone ? `${sessionPhone}@s.whatsapp.net` : undefined;
      console.log(`[ProductsController] Querying live WhatsApp catalog for bizJid=${bizJid}, user=${JSON.stringify(activeSock?.user)}...`);

      // Attempt live catalog fetch using Baileys getCatalog with bounded 3s timeout per strategy
      const effectiveTimeout = process.env.NODE_ENV === 'test' ? 800 : 3000;
      const tryFetchCatalog = async (options) => {
        try {
          console.log('[ProductsController] Calling activeSock.getCatalog with options:', JSON.stringify(options));
          const queryPromise = activeSock.getCatalog(options);
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('getCatalog timeout')), effectiveTimeout)
          );
          return await Promise.race([queryPromise, timeoutPromise]);
        } catch (err) {
          console.warn('[ProductsController] getCatalog attempt failed:', err?.message || err);
          return null;
        }
      };

      catalogResult = null;

      // Strategy 1: getCatalog with explicit target bizJid and limit
      if (bizJid) {
        catalogResult = await tryFetchCatalog({ jid: bizJid, limit });
      }

      // Strategy 2: getCatalog without jid (queries authenticated account directly if strategy 1 failed)
      if (!catalogResult || !Array.isArray(catalogResult.products)) {
        console.log('[ProductsController] Strategy 2: calling getCatalog without explicit jid...');
        catalogResult = await tryFetchCatalog({ limit });
      }

      // Strategy 3: getCatalog using LID if available
      if ((!catalogResult || !Array.isArray(catalogResult.products)) && activeSock?.user?.lid) {
        const lidJid = activeSock.user.lid.split(':')[0] + '@lid';
        console.log('[ProductsController] Strategy 3: calling getCatalog with LID jid:', lidJid);
        catalogResult = await tryFetchCatalog({ jid: lidJid, limit });
      }

      // Strategy 4: Raw IQ query if getCatalog wrapper failed
      if (!catalogResult || !Array.isArray(catalogResult.products)) {
        try {
          console.log('[ProductsController] Strategy 4: sending direct binary IQ query for product_catalog...');
          const { parseCatalogNode } = require('@whiskeysockets/baileys/lib/Utils/business');
          const queryNode = {
            tag: 'iq',
            attrs: {
              to: 's.whatsapp.net',
              type: 'get',
              xmlns: 'w:biz:catalog'
            },
            content: [
              {
                tag: 'product_catalog',
                attrs: {
                  jid: bizJid || activeSock?.user?.id?.split(':')[0] + '@s.whatsapp.net',
                  allow_shop_source: 'true'
                },
                content: [
                  { tag: 'limit', attrs: {}, content: Buffer.from('100') },
                  { tag: 'width', attrs: {}, content: Buffer.from('500') },
                  { tag: 'height', attrs: {}, content: Buffer.from('500') }
                ]
              }
            ]
          };
          const rawRes = await activeSock.query(queryNode, effectiveTimeout);
          console.log('[ProductsController] Raw IQ response received!');
          if (rawRes) {
            catalogResult = parseCatalogNode(rawRes);
            console.log('[ProductsController] Parsed products from raw IQ:', catalogResult?.products?.length);
          }
        } catch (rawErr) {
          console.warn('[ProductsController] Strategy 4 raw IQ failed:', rawErr?.message || rawErr);
        }
      }

      // Strategy 5: Query catalog collections via getCollections when direct product_catalog IQ fails
      if ((!catalogResult || !Array.isArray(catalogResult.products) || catalogResult.products.length === 0) && typeof activeSock?.getCollections === 'function') {
        try {
          console.log('[ProductsController] Strategy 5: querying WhatsApp collections via getCollections...');
          const colRes = await Promise.race([
            activeSock.getCollections(bizJid, 51),
            new Promise((_, reject) => setTimeout(() => reject(new Error('getCollections timeout')), effectiveTimeout)),
          ]);
          const collections = Array.isArray(colRes?.collections) ? colRes.collections : (Array.isArray(colRes) ? colRes : []);
          const collectedProducts = [];
          const seenIds = new Set();
          for (const col of collections) {
            for (const prod of (Array.isArray(col?.products) ? col.products : [])) {
              const pid = String(prod?.id || prod?.productId || prod?.name || '').trim();
              if (!pid || seenIds.has(pid)) continue;
              seenIds.add(pid);
              collectedProducts.push(prod);
            }
          }
          if (collectedProducts.length > 0) {
            catalogResult = { products: collectedProducts };
            console.log('[ProductsController] Extracted products from collections:', collectedProducts.length);
          }
        } catch (colErr) {
          console.warn('[ProductsController] Strategy 5 getCollections failed:', colErr?.message || colErr);
        }
      }

      if (catalogResult && Array.isArray(catalogResult.products) && catalogResult.products.length > 0) {
        waFetched = catalogResult.products.length;
        console.log(`[ProductsController] Successfully retrieved ${waFetched} products from WhatsApp Meta servers (storeId=${targetStoreId || 'none'}).`);

        for (const item of catalogResult.products) {
          let priceVal = Number(item.price) || 0;
          // WhatsApp Business / Baileys returns price in milliunits (1/1000th) or integer units >= 1000
          if (priceVal >= 1000 && Number.isInteger(priceVal)) {
            priceVal = Number((priceVal / 1000).toFixed(2));
          }

          const productImages = Array.isArray(item.imageUrls) && item.imageUrls.length > 0
            ? item.imageUrls
            : (item.image ? [item.image] : []);

          const waScopedId = item.id
            ? (targetStoreId ? `wa_${targetStoreId}_${item.id}` : `wa_${item.id}`)
            : undefined;

          await productRepository.upsertProduct({
            id: waScopedId,
            name: item.name || item.title || 'Produto WhatsApp',
            code: item.retailerId || item.id || '',
            description: item.description || '',
            price: priceVal,
            category: item.category || 'WhatsApp Business',
            stock: item.availability === 'out of stock' ? 0 : 10,
            images: productImages,
            whatsapp_url: item.url || `https://wa.me/p/${item.id}/${sessionPhone}`,
            companyId,
            storeId: targetStoreId,
          });
          syncedCount++;
        }
      }
    }
  } catch (waErr) {
    console.warn('[ProductsController] WhatsApp getCatalog query returned:', waErr.message);
  }

  // If live items were not returned from Meta, automatically run WebCatalogExtractor unless skipped or in test mode
  const shouldSkipWebBridge = skipWebBridge || process.env.NODE_ENV === 'test';
  if (waFetched === 0 && !shouldSkipWebBridge) {
    try {
      const webCatalogExtractor = require('../../../services/webbridge/WebCatalogExtractor');
      const bridgeRes = await webCatalogExtractor.extractCatalog(sessionId, companyId, {
        storeId: targetStoreId,
        phone: sessionPhone,
      });
      if (bridgeRes && bridgeRes.success) {
        syncedCount = bridgeRes.upserted;
        waFetched = bridgeRes.extracted;
      }
    } catch (bridgeErr) {
      console.warn('[ProductsController] WebCatalogExtractor fallback notice:', bridgeErr.message);
    }
  }

  // Clear fast cache so fresh products are served immediately
  if (typeof clearFastCache === 'function') {
    clearFastCache();
  }

  const currentProducts = await productRepository.listProducts({ companyId, storeId: targetStoreId });

  // Broadcast realtime socket event to all clients so they immediately show updated products
  try {
    const io = global.io;
    if (io) {
      io.emit('catalog:synced', {
        sessionId,
        companyId,
        synced: syncedCount,
        waFetched,
        total: currentProducts.length,
        products: currentProducts,
      });
    }
  } catch (ioErr) {
    console.warn('[ProductsController] Socket broadcast error:', ioErr.message);
  }

  return {
    success: true,
    synced: syncedCount,
    waFetched,
    total: currentProducts.length,
    data: currentProducts,
    message: syncedCount > 0
      ? `${syncedCount} produtos importados do WhatsApp Business com sucesso!`
      : `Catálogo de produtos sincronizado com sucesso (${currentProducts.length} itens disponíveis).`,
  };
}

async function syncWhatsAppCatalog(req, res) {
  if (typeof req.setTimeout === 'function') req.setTimeout(90000);
  if (typeof res.setTimeout === 'function') res.setTimeout(90000);
  try {
    const companyId = req.authTenantId || req.companyId || req.user?.companyId || 'default';
    const sessionId = req.body?.sessionId || req.query?.sessionId || 'main';
    const storeId = req.body?.storeId || req.query?.storeId || null;
    const result = await syncWhatsAppCatalogInternal({ companyId, sessionId, storeId });
    return res.json(result);
  } catch (error) {
    console.error('[ProductsController] syncWhatsAppCatalog error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function createProduct(req, res) {
  try {
    const companyId = req.companyId || req.user?.companyId || 'default';
    const {
      name,
      code,
      description,
      price,
      category,
      stock,
      images,
      whatsapp_url,
      promotions,
      condition,
      shipping,
    } = req.body;

    if (!name || String(name).trim().length === 0) {
      return res.status(400).json({ success: false, error: 'O nome do produto é obrigatório.' });
    }

    const priceNum = Number(price);
    if (isNaN(priceNum) || priceNum < 0) {
      return res.status(400).json({ success: false, error: 'Preço inválido.' });
    }

    const customId = req.body.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const saved = await productRepository.upsertProduct({
      id: customId,
      companyId,
      name: String(name).trim(),
      code: String(code || '').trim(),
      description: String(description || '').trim(),
      price: priceNum,
      category: String(category || 'Geral').trim(),
      stock: Number(stock) || 10,
      images: Array.isArray(images) && images.length > 0 ? images : ['/assets/catalog/areia_m3.png'],
      whatsapp_url: whatsapp_url || 'https://wa.me/c/553193672075',
      promotions: promotions || '',
      condition: condition || 'Novo',
      shipping: shipping || 'Pronta Entrega',
    });

    if (typeof clearFastCache === 'function') {
      clearFastCache();
    }

    if (global.io) {
      global.io.emit('catalog:updated', { action: 'create', product: saved, companyId });
    }

    return res.status(201).json({ success: true, data: saved });
  } catch (error) {
    console.error('[ProductsController] createProduct error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function updateProduct(req, res) {
  try {
    const companyId = req.companyId || req.user?.companyId || 'default';
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, error: 'ID do produto é obrigatório.' });
    }

    const existing = await productRepository.getProductById(id, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Produto não encontrado.' });
    }

    const updated = await productRepository.upsertProduct({
      ...existing,
      ...req.body,
      id,
      companyId,
      price: req.body.price !== undefined ? Number(req.body.price) : existing.price,
      images: req.body.images || existing.images,
    });

    if (typeof clearFastCache === 'function') {
      clearFastCache();
    }

    if (global.io) {
      global.io.emit('catalog:updated', { action: 'update', product: updated, companyId });
    }

    return res.json({ success: true, data: updated });
  } catch (error) {
    console.error('[ProductsController] updateProduct error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function deleteProduct(req, res) {
  try {
    const companyId = req.companyId || req.user?.companyId || 'default';
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, error: 'ID do produto é obrigatório.' });
    }

    const deleted = await productRepository.deleteProduct(id, companyId);

    if (typeof clearFastCache === 'function') {
      clearFastCache();
    }

    if (global.io) {
      global.io.emit('catalog:updated', { action: 'delete', id, companyId });
    }

    return res.json({ success: Boolean(deleted), id });
  } catch (error) {
    console.error('[ProductsController] deleteProduct error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function uploadProductImage(req, res) {
  try {
    const fs = require('fs');
    const path = require('path');

    let buffer = null;
    let ext = '.png';

    if (req.file && req.file.buffer) {
      buffer = req.file.buffer;
      ext = path.extname(req.file.originalname) || '.png';
    } else if (req.body?.base64 || req.body?.dataUrl || req.body?.image) {
      const raw = String(req.body.base64 || req.body.dataUrl || req.body.image);
      const match = raw.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
      if (match) {
        ext = `.${match[1] === 'jpeg' ? 'jpg' : match[1]}`;
        buffer = Buffer.from(match[2], 'base64');
      } else {
        buffer = Buffer.from(raw.replace(/^data:[^;]+;base64,/, ''), 'base64');
      }
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'Nenhuma imagem enviada.' });
    }

    const fileName = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    const relativeUrl = `/assets/catalog/uploads/${fileName}`;

    // Lista de diretórios alvo (locais e de produção)
    const targetDirs = [
      path.join(process.cwd(), 'frontend-official', 'public', 'assets', 'catalog', 'uploads'),
      path.join(process.cwd(), 'frontend-official', 'dist', 'assets', 'catalog', 'uploads'),
      path.join(process.cwd(), 'public', 'assets', 'catalog', 'uploads'),
      '/www/zapai/assets/catalog/uploads',
      '/etc/icontainer/apps/openresty/openresty/www/zapai/assets/catalog/uploads',
    ];

    let written = 0;
    for (const dir of targetDirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, fileName), buffer);
        written++;
      } catch (_) {}
    }

    return res.status(201).json({
      success: true,
      url: relativeUrl,
      fileName,
      size: buffer.length,
    });
  } catch (error) {
    console.error('[ProductsController] uploadProductImage error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  uploadProductImage,
  syncWhatsAppCatalog,
  syncWhatsAppCatalogInternal,
  CORE_STORE_PRODUCTS,
};
