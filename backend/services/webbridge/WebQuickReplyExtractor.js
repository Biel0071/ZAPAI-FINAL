'use strict';

const webBridgeSessionManager = require('./WebBridgeSessionManager');
const quickReplyService = require('../quickReplyService');

/**
 * Normalizes raw quick reply items collected from WhatsApp Web Store or IndexedDB.
 * Filters invalid entries and deduplicates by normalized shortcut.
 * @param {Array<{shortcut?: string, message?: string, text?: string, body?: string}>} rawEntries
 * @returns {Array<{shortcut: string, message: string}>}
 */
function normalizeExtractedQuickReplies(rawEntries = []) {
  const deduped = new Map();
  for (const item of Array.isArray(rawEntries) ? rawEntries : []) {
    const shortcut = String(item?.shortcut || item?.title || '')
      .replace(/^\/+/, '')
      .trim()
      .slice(0, 60);
    const message = String(item?.message ?? item?.text ?? item?.body ?? '').trim();
    if (!shortcut || !message) continue;
    const key = shortcut.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, { shortcut, message });
    }
  }
  return Array.from(deduped.values());
}

/**
 * Evaluates inside the authenticated WhatsApp Web Chromium page to detect Business quick replies.
 * Tries window.Store collections first, then falls back to IndexedDB `model-storage`.
 */
async function extractFromWhatsappWebPage(page) {
  if (!page || page.isClosed()) return [];
  return page.evaluate(async () => {
    const collected = [];
    try {
      const store = window.Store || {};
      const collections = [
        store.QuickReply,
        store.QuickReplyCollection,
        store.QuickReplies,
        store.BusinessQuickReply,
      ].filter(Boolean);

      for (const col of collections) {
        const models =
          (typeof col.getModelsArray === 'function' ? col.getModelsArray() : null) ||
          (Array.isArray(col.models) ? col.models : null) ||
          (Array.isArray(col._models) ? col._models : null) ||
          [];
        for (const m of models) {
          if (!m) continue;
          const shortcut = m.shortcut || m.attributes?.shortcut || '';
          const message = m.message || m.text || m.body || m.attributes?.message || '';
          if (shortcut && message) {
            collected.push({ shortcut: String(shortcut), message: String(message) });
          }
        }
      }
    } catch (_) {}

    if (collected.length > 0) return collected;

    // Fallback: inspect WhatsApp Web IndexedDB `model-storage` quick-reply stores
    try {
      const dbResult = await new Promise((resolve) => {
        const req = indexedDB.open('model-storage');
        req.onerror = () => resolve([]);
        req.onsuccess = () => {
          try {
            const db = req.result;
            const storeNames = Array.from(db.objectStoreNames || []).filter((name) =>
              /quick.?repl/i.test(String(name)),
            );
            if (!storeNames.length) {
              db.close();
              resolve([]);
              return;
            }
            const tx = db.transaction(storeNames, 'readonly');
            const rows = [];
            let pending = storeNames.length;
            for (const storeName of storeNames) {
              const os = tx.objectStore(storeName);
              const getAllReq = os.getAll();
              getAllReq.onsuccess = () => {
                for (const r of getAllReq.result || []) {
                  const shortcut = r?.shortcut || r?.attributes?.shortcut || '';
                  const message = r?.message || r?.text || r?.body || r?.attributes?.message || '';
                  if (shortcut && message) {
                    rows.push({ shortcut: String(shortcut), message: String(message) });
                  }
                }
                pending -= 1;
                if (pending <= 0) {
                  db.close();
                  resolve(rows);
                }
              };
              getAllReq.onerror = () => {
                pending -= 1;
                if (pending <= 0) {
                  db.close();
                  resolve(rows);
                }
              };
            }
          } catch (_) {
            resolve([]);
          }
        };
      });
      if (Array.isArray(dbResult)) {
        collected.push(...dbResult);
      }
    } catch (_) {}

    return collected;
  }).catch(() => []);
}

class WebQuickReplyExtractor {
  constructor() {
    this.isSyncing = false;
  }

  /**
   * Detects quick replies from the WhatsApp Web browser session and imports them
   * with `source: 'whatsapp'` into quickReplyService.
   */
  async extractQuickReplies(sessionId = 'main', companyId = 'default', options = {}) {
    if (this.isSyncing) {
      throw new Error('Sincronização de respostas rápidas já está em andamento.');
    }
    const sId = String(sessionId || 'main').trim().toLowerCase();
    const state = webBridgeSessionManager.getSessionState(sId, companyId);
    if (!state.available) {
      return {
        success: false,
        connected: false,
        reason: 'playwright_unavailable',
        extracted: 0,
        created: 0,
        updated: 0,
        skipped: 0,
      };
    }
    if (!state.authenticated && !options.launchIfDisconnected) {
      return {
        success: false,
        connected: false,
        reason: 'webbridge_not_connected',
        extracted: 0,
        created: 0,
        updated: 0,
        skipped: 0,
      };
    }

    this.isSyncing = true;
    try {
      const raw = await webBridgeSessionManager.executeOnPage(sId, companyId, async (page) => {
        const currentAuth = await webBridgeSessionManager.checkAuthentication(page);
        if (!currentAuth?.authenticated) {
          return null;
        }
        return extractFromWhatsappWebPage(page);
      });

      if (raw === null) {
        return {
          success: false,
          connected: false,
          reason: 'whatsapp_web_not_authenticated',
          extracted: 0,
          created: 0,
          updated: 0,
          skipped: 0,
        };
      }

      const entries = normalizeExtractedQuickReplies(raw);
      const imported = entries.length
        ? await quickReplyService.importWhatsappQuickReplies(companyId, entries, { sessionId: sId })
        : { created: 0, updated: 0, skipped: 0 };

      if (global.io && entries.length > 0) {
        global.io.emit('quick_replies:synced', {
          sessionId: sId,
          companyId,
          extracted: entries.length,
          ...imported,
          timestamp: new Date().toISOString(),
        });
      }

      return {
        success: true,
        connected: true,
        extracted: entries.length,
        ...imported,
        entries,
      };
    } finally {
      this.isSyncing = false;
    }
  }
}

module.exports = new WebQuickReplyExtractor();
module.exports.WebQuickReplyExtractor = WebQuickReplyExtractor;
module.exports.normalizeExtractedQuickReplies = normalizeExtractedQuickReplies;
