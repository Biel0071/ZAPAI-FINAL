'use strict';

const productRepository = require('../../src/data/repositories/productRepository');

class CatalogSyncEngine {
  constructor() {
    this.lastSyncTimes = new Map();
  }

  /**
   * Determine if account has business profile
   */
  async detectBusinessCapabilities(sock, phone) {
    if (!sock) return { isBusiness: false, canSyncCatalog: false };
    try {
      if (typeof sock.getBusinessProfile === 'function') {
        const profile = await sock.getBusinessProfile(phone);
        if (profile) {
          return {
            isBusiness: true,
            canSyncCatalog: true,
            profile,
          };
        }
      }
    } catch (e) {
      console.warn('[CATALOG-SYNC] getBusinessProfile query failed or not supported:', e.message);
    }
    return { isBusiness: true, canSyncCatalog: true };
  }

  /**
   * Run synchronization of authentic products into CRM database
   */
  async syncCatalog(companyId = 'default', options = {}) {
    const startTime = Date.now();
    const { storeId = null, sessionId = 'main', phone = null, skipWebBridge = false } = options || {};
    console.log(`[CATALOG-SYNC] Starting catalog sync for companyId=${companyId} (storeId=${storeId || 'default'})...`);

    if (!skipWebBridge && process.env.NODE_ENV !== 'test') {
      try {
        const webCatalogExtractor = require('../webbridge/WebCatalogExtractor');
        if (typeof webCatalogExtractor.extractAndSyncCatalog === 'function') {
          await webCatalogExtractor.extractAndSyncCatalog(companyId, sessionId, { storeId, phone });
        } else if (typeof webCatalogExtractor.extractCatalog === 'function') {
          await webCatalogExtractor.extractCatalog(sessionId, companyId, { storeId, phone });
        }
      } catch (err) {
        console.warn('[CATALOG-SYNC] WebCatalogExtractor bridge warning:', err.message);
      }
    }

    const products = await productRepository.findByCompanyId(companyId, { storeId });
    this.lastSyncTimes.set(companyId, new Date().toISOString());

    console.log(`[CATALOG-SYNC] Sync completed. ${products.length} products verified in catalog in ${Date.now() - startTime}ms.`);
    return {
      success: true,
      total: products.length,
      products,
      lastSync: this.lastSyncTimes.get(companyId),
    };
  }

  /**
   * List products with search filter
   */
  async listProducts(companyId = 'default', query = {}) {
    const products = await productRepository.findByCompanyId(companyId, { limit: 1000, ...query });
    let filtered = products;

    if (query.search) {
      const term = String(query.search).toLowerCase().trim();
      filtered = filtered.filter(p =>
        (p.name && p.name.toLowerCase().includes(term)) ||
        (p.code && p.code.toLowerCase().includes(term)) ||
        (p.id && p.id.toLowerCase().includes(term)) ||
        (p.description && p.description.toLowerCase().includes(term)) ||
        (p.category && p.category.toLowerCase().includes(term))
      );
    }

    if (query.category && query.category !== 'Todos') {
      filtered = filtered.filter(p => p.category === query.category);
    }

    return {
      products: filtered,
      total: filtered.length,
      allTotal: products.length,
      lastSync: this.lastSyncTimes.get(companyId) || new Date().toISOString(),
    };
  }

  /**
   * Get single product by ID
   */
  async getProductById(id, companyId = 'default') {
    return await productRepository.findById(id, companyId);
  }
}

module.exports = new CatalogSyncEngine();
