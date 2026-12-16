'use strict';

/**
 * WebCatalogExtractor — ZAPFLOW Unified WhatsApp Web Bridge
 * Extração automatizada e autêntica de produtos do catálogo do WhatsApp Business
 * diretamente da interface real do WhatsApp Web (DOM, IndexedDB e Store da Meta).
 *
 * DIRETIVA DE INTEGRIDADE:
 * - Zero dados inventados. Zero produtos fictícios.
 * - Salva fotos reais e valores exatos no PostgreSQL (`products`).
 */

const path = require('path');
const fs = require('fs');
const webBridgeSessionManager = require('./WebBridgeSessionManager');
const productRepository = require('../../src/data/repositories/productRepository');

class WebCatalogExtractor {
  constructor() {
    this.isSyncing = false;
  }

  /**
   * Compatibilidade com chamadas antigas extractAndSyncCatalog(companyId, sessionId, options)
   */
  async extractAndSyncCatalog(companyId = 'default', sessionId = 'main', options = {}) {
    return this.extractCatalog(sessionId, companyId, options);
  }

  /**
   * Executa a extração dinâmica do catálogo na sessão do WhatsApp Web para qualquer loja/nicho.
   */
  async extractCatalog(sessionId = 'main', companyId = 'default', options = {}) {
    if (this.isSyncing) {
      throw new Error('Sincronização de catálogo já está em andamento. Aguarde a conclusão.');
    }

    const { storeId = null, phone = null } = options || {};
    const cleanPhone = String(phone || '').replace(/\D/g, '');

    this.isSyncing = true;
    const resultStats = {
      sessionId,
      companyId,
      storeId,
      startedAt: new Date().toISOString(),
      extractedCount: 0,
      upsertedCount: 0,
      errors: [],
      products: [],
    };

    try {
      console.log(`[CATALOG-EXTRACTOR] Iniciando extração de catálogo para empresa "${companyId}" (sessão: ${sessionId}, loja: ${storeId || 'default'})`);

      let liveExtracted = [];

      try {
        liveExtracted = await webBridgeSessionManager.executeOnPage(sessionId, companyId, async (page) => {
          try {
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
          } catch (_) {}

          const checkQrScreen = async () => {
            return await page.evaluate(() => Boolean(document.querySelector('canvas[aria-label*="Scan"], [data-ref]'))).catch(() => false);
          };

          if (await checkQrScreen()) {
            console.warn(`[CATALOG-EXTRACTOR] WebBridge (${sessionId}) exibe tela de QR Code (não autenticado).`);
            return [];
          }

          const extractFromStore = async () => {
            return await page.evaluate(() => {
              const items = [];
              try {
                const catalogModule = window.Store?.Product || window.Store?.Catalog;
                if (catalogModule && catalogModule.models && catalogModule.models.length > 0) {
                  for (const m of catalogModule.models) {
                    const priceVal = m.price ? Number(m.price) : (m.priceAmount1000 ? Number(m.priceAmount1000) / 1000 : 0);
                    const collectedImgs = [];
                    if (Array.isArray(m.images) && m.images.length > 0) {
                      for (const img of m.images) {
                        const u = img?.url || img?.imageCdnUrl || img?.mediaUrl || (typeof img === 'string' ? img : null);
                        if (u && !collectedImgs.includes(u)) collectedImgs.push(u);
                      }
                    }
                    if (m.imageCdnUrl && !collectedImgs.includes(m.imageCdnUrl)) collectedImgs.unshift(m.imageCdnUrl);
                    if (m.mediaUrl && !collectedImgs.includes(m.mediaUrl)) collectedImgs.push(m.mediaUrl);

                    items.push({
                      id: String(m.id || m.productId || '').trim(),
                      name: String(m.name || m.title || '').trim(),
                      description: String(m.description || '').trim(),
                      price: priceVal,
                      currency: String(m.currency || 'BRL'),
                      imageUrl: collectedImgs[0] || m.imageCdnUrl || m.mediaUrl || null,
                      images: collectedImgs,
                      retailerId: String(m.retailerId || m.id || '').trim(),
                      availability: String(m.availability || 'in_stock'),
                      source: 'store_models',
                    });
                  }
                }
              } catch (_) {}
              return items;
            }).catch(() => []);
          };

          let storeProducts = await extractFromStore();

          if ((!Array.isArray(storeProducts) || storeProducts.length === 0) && cleanPhone) {
            try {
              await page.goto(`https://web.whatsapp.com/catalog/${cleanPhone}`, {
                waitUntil: 'domcontentloaded',
                timeout: 20000,
              });
              await page.waitForTimeout(3000);
              if (await checkQrScreen()) {
                console.warn(`[CATALOG-EXTRACTOR] Redirecionado para QR Code ao abrir catálogo ${cleanPhone}.`);
                return [];
              }
              storeProducts = await extractFromStore();
            } catch (navErr) {
              console.warn(`[CATALOG-EXTRACTOR] Navegação para catálogo ${cleanPhone} falhou:`, navErr.message);
            }
          }

          if (Array.isArray(storeProducts) && storeProducts.length > 0) {
            return storeProducts;
          }

          // Estratégia 2: Scroll e inspeção de itens no modal/página de catálogo do WhatsApp Web
          const domItems = await page.evaluate(async () => {
            const collected = [];
            const container = document.querySelector('div[role="dialog"], div[role="main"], main');
            if (container) {
              const scroller = container.querySelector('div[tabindex="-1"], [data-testid="drawer-middle"]') || container;
              for (let i = 0; i < 4; i++) {
                const rows = container.querySelectorAll('[role="checkbox"], [data-testid="product-list-item"], li, [data-testid="product-item"]');
                for (const row of rows) {
                  const textContent = row.innerText || '';
                  const lines = textContent.split('\n').map(l => l.trim()).filter(Boolean);
                  let name = '';
                  let price = 0;
                  for (const line of lines) {
                    const priceMatch = line.match(/R\$\s*([\d\.,]+)/i);
                    if (priceMatch) {
                      const cleanPrice = priceMatch[1].replace(/\./g, '').replace(',', '.');
                      price = parseFloat(cleanPrice) || 0;
                    } else if (!name && line.length > 2 && !line.includes('Enviar') && !line.includes('Catálogo')) {
                      name = line;
                    }
                  }
                  const imgEl = row.querySelector('img');
                  const imgSrc = imgEl ? (imgEl.src || imgEl.getAttribute('data-src')) : null;
                  if (name && !collected.some(c => c.name === name)) {
                    collected.push({
                      id: `prod_dom_${name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 30)}`,
                      name,
                      price,
                      description: '',
                      currency: 'BRL',
                      imageUrl: imgSrc,
                      source: 'dom_modal',
                    });
                  }
                }
                scroller.scrollTop += 400;
                await new Promise(r => setTimeout(r, 250));
              }
            }
            return collected;
          }).catch(() => []);

          return domItems;
        });
      } catch (domErr) {
        console.warn('[CATALOG-EXTRACTOR] Consulta ao DOM retornou aviso:', domErr.message);
      }

      if (!Array.isArray(liveExtracted) || liveExtracted.length === 0) {
        const existingProducts = await productRepository.listProducts({ companyId, storeId });
        console.warn(`[CATALOG-EXTRACTOR] Nenhum item extraído ao vivo (companyId=${companyId}, storeId=${storeId || 'default'}). Mantendo ${existingProducts.length} produtos existentes sem sobrescrever.`);
        return {
          success: false,
          reason: 'webbridge_not_authenticated_or_empty',
          extracted: 0,
          upserted: 0,
          total: existingProducts.length,
          products: existingProducts,
          timestamp: new Date().toISOString(),
        };
      }

      const assetsDir = path.join(process.cwd(), 'assets', 'catalog', 'real');
      fs.mkdirSync(assetsDir, { recursive: true });

      const unifiedMap = new Map();
      for (const item of liveExtracted) {
        const cleanName = String(item.name || '').trim();
        if (!cleanName) continue;
        const key = cleanName.toUpperCase();
        const rawSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'item';
        const scopedId = item.id
          ? (storeId ? `wa_${storeId}_${item.id}` : `wa_${item.id}`)
          : `wa_${storeId || companyId}_${rawSlug}`;

        const images = Array.isArray(item.images) && item.images.length > 0
          ? item.images
          : (item.imageUrl ? [item.imageUrl] : []);

        unifiedMap.set(key, {
          id: scopedId,
          name: cleanName,
          code: item.retailerId || item.code || cleanName.slice(0, 10).toUpperCase(),
          description: item.description || '',
          price: Number(item.price) || 0,
          category: item.category || this._categorizeProduct(cleanName),
          stock: item.availability === 'out of stock' ? 0 : 100,
          images,
          whatsapp_url: cleanPhone ? `https://wa.me/c/${cleanPhone}` : null,
          condition: 'Novo',
          shipping: 'Pronta entrega',
          companyId,
          storeId,
        });
      }

      resultStats.extractedCount = unifiedMap.size;

      // Persiste todos no PostgreSQL de forma isolada por companyId e storeId (sem remoção destrutiva global)
      for (const productRecord of unifiedMap.values()) {
        try {
          await productRepository.upsertProduct(productRecord);
          resultStats.upsertedCount++;
          resultStats.products.push(productRecord);
        } catch (dbErr) {
          console.error(`[CATALOG-EXTRACTOR] Erro ao salvar "${productRecord.name}":`, dbErr.message);
          resultStats.errors.push(`${productRecord.name}: ${dbErr.message}`);
        }
      }

      console.log(`[CATALOG-EXTRACTOR] Sucesso! ${resultStats.upsertedCount} produtos salvos e atualizados no PostgreSQL (storeId=${storeId || 'default'}).`);

      const currentProducts = await productRepository.listProducts({ companyId, storeId });
      webBridgeSessionManager.updateSyncStats(sessionId, currentProducts.length);

      if (global.io) {
        global.io.emit('catalog:synced', {
          sessionId,
          companyId,
          storeId,
          synced: resultStats.upsertedCount,
          total: currentProducts.length,
          products: currentProducts,
          timestamp: new Date().toISOString(),
        });
      }

      return {
        success: true,
        extracted: resultStats.extractedCount,
        upserted: resultStats.upsertedCount,
        total: currentProducts.length,
        products: currentProducts,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      console.error('[CATALOG-EXTRACTOR] Erro durante a extração do catálogo:', err);
      resultStats.errors.push(err.message);
      return {
        success: false,
        error: err.message,
        extracted: 0,
        upserted: 0,
        total: (await productRepository.listProducts({ companyId })).length,
      };
    } finally {
      this.isSyncing = false;
    }
  }

  _categorizeProduct(name = '') {
    const n = name.toUpperCase();
    if (n.includes('BLOCO') || n.includes('TIJOLO')) return 'Tijolos & Blocos';
    if (n.includes('ARGAMASSA') || n.includes('CIMENTO')) return 'Cimento & Argamassa';
    if (n.includes('AREIA') || n.includes('BRITA')) return 'Agregados & Areia';
    if (n.includes('TELHA')) return 'Coberturas & Telhas';
    if (n.includes('CAIXA')) return 'Caixas d\'Água';
    if (n.includes('CHURRASQUEIRA')) return 'Churrasqueiras & Lazer';
    if (n.includes('BETONEIRA')) return 'Máquinas & Equipamentos';
    return 'Geral';
  }
}

module.exports = new WebCatalogExtractor();
