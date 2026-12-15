/**
 * Baileys outbound senders.
 * Extracted from whatsappService.legacy.js (Phase 2b-2).
 *
 * Strategy: accept `sock` as a parameter, check connection via the
 * tenant-indexed `sessionStateService` (which is kept in lock-step with
 * the legacy `isWhatsAppConnected` flag and `global.whatsappSession`),
 * and delegate media payload construction to `whatsapp/media/payload`.
 *
 * No module-scoped mutable state.
 */

const sessionStateService = require('../../sessionStateService');
const { ensureWhatsAppJid } = require('../shared/identifiers');
const {
  getDocumentFileName,
  toMediaPayload,
} = require('../media/payload');
const { preparePttAudio } = require('./audioPttHelper');
const lidMapper = require('../shared/lidMapper');
const messageAckPipeline = require('../../messageAckPipeline');

if (!global.systemSentMessageIds) {
  global.systemSentMessageIds = new Set();
}
if (!global.inFlightSystemOutbounds) {
  global.inFlightSystemOutbounds = new Map();
}

function pruneExpiredInFlightOutbounds(now = Date.now()) {
  if (!global.inFlightSystemOutbounds) return;
  for (const [k, exp] of global.inFlightSystemOutbounds.entries()) {
    if (exp <= now) {
      global.inFlightSystemOutbounds.delete(k);
    }
  }
}

function markPendingSystemOutbound(jid, phone = '', ttlMs = 25000) {
  if (!global.inFlightSystemOutbounds) {
    global.inFlightSystemOutbounds = new Map();
  }
  const now = Date.now();
  pruneExpiredInFlightOutbounds(now);
  const expiresAt = now + Math.max(2000, Number(ttlMs) || 25000);
  const candidates = new Set();
  const cleanJid = String(jid || '').trim();
  if (cleanJid) {
    candidates.add(cleanJid);
    candidates.add(cleanJid.split('@')[0].split(':')[0]);
  }
  const cleanPhone = String(phone || '').trim();
  if (cleanPhone) {
    candidates.add(cleanPhone);
    const digits = cleanPhone.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (digits) candidates.add(digits);
  }
  for (const key of candidates) {
    if (key) {
      global.inFlightSystemOutbounds.set(key, expiresAt);
    }
  }
}

function isPendingSystemOutbound(remoteJid = '') {
  if (!global.inFlightSystemOutbounds || !remoteJid) return false;
  const now = Date.now();
  pruneExpiredInFlightOutbounds(now);
  const raw = String(remoteJid || '').trim();
  const bare = raw.split('@')[0].split(':')[0];
  const exp = global.inFlightSystemOutbounds.get(raw) ?? global.inFlightSystemOutbounds.get(bare);
  return typeof exp === 'number' && exp > now;
}

function registerSystemOutbound(sendResult, jid, phone) {
  if (!sendResult?.key?.id) return;
  const msgId = sendResult.key.id;
  global.systemSentMessageIds.add(msgId);
  if (global.systemSentMessageIds.size > 2000) {
    const firstItem = global.systemSentMessageIds.values().next().value;
    global.systemSentMessageIds.delete(firstItem);
  }
  try {
    messageAckPipeline.transitionAck(msgId, messageAckPipeline.ACK_STATES.SENT, {
      remoteJid: jid,
      phone: phone || jid.split('@')[0],
    });
  } catch (_) {}
}

function isWhatsAppConnected() {
  // Phase 2c: sessionStateService is the authoritative source. The listener
  // in `connection/stableSession.js` calls `setWhatsappSession` on open/close,
  // which also keeps `global.whatsappSession` in sync as a defensive alias
  // for any external consumer that might still read it directly.
  try {
    const state = sessionStateService.getWhatsappSession();
    if (state?.connected === true) {
      return true;
    }
  } catch (_error) {
    // service not initialised yet - fall through.
  }

  if (global.whatsappSession?.connected === true) {
    return true;
  }

  // Fallback: check if ANY active session in the registry is connected
  try {
    const { activeSessions } = require('../state/registry');
    if (activeSessions) {
      const anyConnected = Object.values(activeSessions).some(
        (session) => session && (session.status === 'connected' || session.connected === true)
      );
      if (anyConnected) {
        return true;
      }
    }
  } catch (_err) {
    // ignore
  }

  return false;
}

function ensureSocket(sock) {
  if (!sock || !sock.user || !sock.ws || (sock.ws.readyState !== undefined && sock.ws.readyState !== 1)) {
    throw new Error('WhatsApp socket offline');
  }

  if (!isWhatsAppConnected()) {
    throw new Error('WHATSAPP_OFFLINE');
  }
}

const withTimeout = (promise, ms, errorMessage = 'Operation timed out') => {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(errorMessage));
    }, ms);
  });
  return Promise.race([
    promise,
    timeoutPromise
  ]).finally(() => {
    clearTimeout(timeoutId);
  });
};

async function sendWithRetry(fn, retries = 2) {
  const totalRetries = Math.max(1, Number(retries) || 2);

  for (let i = 0; i < totalRetries; i += 1) {
    try {
      const promise = fn();
      return await withTimeout(promise, 20000, 'WhatsApp send timeout');
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`Send message attempt ${i + 1} failed:`, error.message || error);

      if (i === totalRetries - 1) {
        throw error;
      }

      const backoffDelay = Math.min(3000, 500 * Math.pow(2, i));
      await new Promise((resolve) => setTimeout(resolve, backoffDelay));
    }
  }

  return undefined;
}

// In-memory JID resolution cache to avoid repeated onWhatsApp calls.
// Key = raw digits, Value = { jid, ts }. Entries expire after 5 minutes.
const jidResolveCache = new Map();
const JID_CACHE_TTL_MS = 5 * 60 * 1000;

function getCachedJid(digits) {
  const entry = jidResolveCache.get(digits);
  if (!entry) return null;
  if (Date.now() - entry.ts > JID_CACHE_TTL_MS) {
    jidResolveCache.delete(digits);
    return null;
  }
  return entry.jid;
}

function setCachedJid(digits, jid) {
  // Cap cache size to prevent memory leaks
  if (jidResolveCache.size > 5000) {
    const firstKey = jidResolveCache.keys().next().value;
    jidResolveCache.delete(firstKey);
  }
  jidResolveCache.set(digits, { jid, ts: Date.now() });
}

async function resolveRegisteredJid(sock, jid, options = {}) {
  const requireRegistered = options.requireRegistered !== false;
  if (!jid || !sock || typeof sock.onWhatsApp !== 'function') {
    return jid;
  }

  // If destination is @lid, check if we have the mapped real phone number.
  // Sending directly to @lid breaks WhatsApp Web companion synchronization,
  // showing "Aguardando mensagem. Essa ação pode levar alguns instantes".
  if (jid.endsWith('@lid')) {
    if (options.resolveLidToPhone) {
      const rawLid = jid.split('@')[0].split(':')[0];
      const mappedPhone = await lidMapper.getPhoneForLid(rawLid);
      if (mappedPhone) {
        console.log(`[JID-RESOLVE] Resolved incoming LID ${rawLid} -> phone JID ${mappedPhone}@s.whatsapp.net`);
        jid = `${mappedPhone}@s.whatsapp.net`;
      } else {
        return jid;
      }
    } else {
      return jid;
    }
  }
  if (!jid.endsWith('@s.whatsapp.net')) {
    return jid;
  }

  const clean = jid.split('@')[0];
  if (!clean || !/^\d+$/.test(clean)) {
    return jid;
  }

  const cached = getCachedJid(clean);
  if (cached) {
    return cached;
  }

  const queryCandidate = async (candidateJid, reason) => {
    let checkResult;
    try {
      checkResult = await withTimeout(sock.onWhatsApp(candidateJid), 10000, 'onWhatsApp timeout');
    } catch (err) {
      console.warn(`[JID-RESOLVE] onWhatsApp timeout for ${candidateJid}:`, err.message);
      return null;
    }
    if (Array.isArray(checkResult) && checkResult.length > 0 && checkResult[0].exists) {
      let resolvedJid = checkResult[0].jid || candidateJid;
      if (resolvedJid.includes(':')) {
        resolvedJid = `${resolvedJid.split(':')[0]}@s.whatsapp.net`;
      }
      if (checkResult[0].lid) {
        const lidStr = `${String(checkResult[0].lid).split('@')[0].split(':')[0]}@lid`;
        const lidClean = lidStr.split('@')[0];
        global.phoneToLidMap?.set(clean, lidClean);
        global.lidToPhoneMap?.set(lidClean, clean);
        lidMapper.saveMapping(lidClean, clean).catch(() => {});
        if (options?.preferLid !== false) {
          resolvedJid = lidStr;
        }
      }
      setCachedJid(clean, resolvedJid);
      if (resolvedJid !== jid || reason) {
        console.log(`[JID-RESOLVE] ${reason || 'resolved'} ${clean} -> ${resolvedJid}`);
      }
      return resolvedJid;
    }
    return null;
  };

  try {
    const original = await queryCandidate(jid);
    if (original) return original;

    if (clean.startsWith('55') && clean.length === 13) {
      const ddd = clean.substring(2, 4);
      const number = clean.substring(5);
      const clean12 = `55${ddd}${number}`;
      const resolved = await queryCandidate(`${clean12}@s.whatsapp.net`, 'BR 13-to-12 fallback');
      if (resolved) return resolved;
    }

    if (clean.startsWith('55') && clean.length === 12) {
      const ddd = clean.substring(2, 4);
      const number = clean.substring(4);
      const clean13 = `55${ddd}9${number}`;
      const resolved = await queryCandidate(`${clean13}@s.whatsapp.net`, 'BR 12-to-13 fallback');
      if (resolved) return resolved;
    }
  } catch (err) {
    console.warn(`[JID-RESOLVE] onWhatsApp query failed for ${clean}, proceeding with default JID:`, err.message);
    return jid;
  }

  if (options?.requireRegistered) {
    const error = new Error(`Destinatário WhatsApp não encontrado para o número ${clean}.`);
    error.code = 'WHATSAPP_NUMBER_NOT_FOUND';
    throw error;
  }

  // Fallback to default formatted JID to guarantee delivery attempt over Baileys
  return jid;
}

async function checkBeforeSend(beforeSend) {
  if (typeof beforeSend !== 'function') return;
  const permission = await beforeSend();
  if (permission === false || permission?.allowed === false) {
    throw Object.assign(new Error('Resposta automática cancelada antes do transporte.'), {
      code: 'AUTOMATED_REPLY_CANCELLED', reason: permission?.reason || 'automation_disabled', nonRetryable: true,
    });
  }
}

async function sendMessage(sock, phone, text, options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  const { beforeSend, ...transportOptions } = options;
  await checkBeforeSend(beforeSend);

  try {
    markPendingSystemOutbound(jid, phone);
    console.log(`[WHATSAPP-SEND] transport_call kind=text jid=${jid}`);
    const result = await sendWithRetry(
      () => sock.sendMessage(jid, { text }, transportOptions),
      // A send timeout is ambiguous: WhatsApp may already have accepted the
      // message. Retrying here can create duplicate deliveries. Retries are
      // handled by the outbound queue at item level instead.
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendMessage failed JID=${jid}:`, {
      phone,
      text: text?.substring(0, 100),
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendImage(sock, phone, imagePath, caption = '', options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  await checkBeforeSend(options.beforeSend);

  try {
    markPendingSystemOutbound(jid, phone);
    const result = await sendWithRetry(
      () =>
        sock.sendMessage(jid, {
          image: toMediaPayload(imagePath),
          ...(caption ? { caption } : {}),
        }),
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendImage failed JID=${jid}:`, {
      phone,
      imagePath,
      caption: caption?.substring(0, 100),
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendVideo(sock, phone, videoPath, caption = '', options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  await checkBeforeSend(options.beforeSend);

  try {
    markPendingSystemOutbound(jid, phone);
    const result = await sendWithRetry(
      () =>
        sock.sendMessage(jid, {
          video: toMediaPayload(videoPath),
          ...(caption ? { caption } : {}),
        }),
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendVideo failed JID=${jid}:`, {
      phone,
      videoPath,
      caption: caption?.substring(0, 100),
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendAudio(sock, phone, audioPath, ptt = true, mimetype, options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  await checkBeforeSend(options.beforeSend);

  const isPtt = ptt !== false;
  let messagePayload;
  if (isPtt) {
    const prepared = await preparePttAudio(audioPath);
    messagePayload = {
      audio: prepared.payload,
      mimetype: prepared.mimetype || 'audio/ogg; codecs=opus',
      ptt: true,
      ...(prepared.seconds ? { seconds: prepared.seconds } : {}),
      ...(prepared.waveform ? { waveform: prepared.waveform } : {}),
    };
  } else {
    messagePayload = {
      audio: toMediaPayload(audioPath),
      mimetype: mimetype || 'audio/mp4',
      ptt: false,
    };
  }

  try {
    markPendingSystemOutbound(jid, phone);
    const result = await sendWithRetry(
      () => sock.sendMessage(jid, messagePayload),
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendAudio failed JID=${jid}:`, {
      phone,
      audioPath,
      ptt,
      mimetype,
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendDocument(sock, phone, docPath, fileName, mimetype, options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  await checkBeforeSend(options.beforeSend);

  try {
    markPendingSystemOutbound(jid, phone);
    const result = await sendWithRetry(
      () =>
        sock.sendMessage(jid, {
          document: toMediaPayload(docPath),
          fileName: getDocumentFileName(docPath, fileName),
          ...(mimetype ? { mimetype } : {}),
        }),
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendDocument failed JID=${jid}:`, {
      phone,
      docPath,
      fileName,
      mimetype,
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendSticker(sock, phone, stickerPath, options = {}) {
  ensureSocket(sock);
  let jid = ensureWhatsAppJid(phone);
  jid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
  await checkBeforeSend(options.beforeSend);

  try {
    markPendingSystemOutbound(jid, phone);
    const result = await sendWithRetry(
      () =>
        sock.sendMessage(jid, {
          sticker: toMediaPayload(stickerPath),
        }),
      1
    );
    registerSystemOutbound(result, jid, phone);
    return result;
  } catch (error) {
    console.error(`[WHATSAPP-SEND-ERROR] sendSticker failed JID=${jid}:`, {
      phone,
      stickerPath,
      errorMessage: error?.message,
      errorCode: error?.code,
      errorStack: error?.stack,
      error,
    });
    throw error;
  }
}

async function sendMediaMessage(
  sock,
  phone,
  mediaType,
  mediaPath,
  options = {}
) {
  const { caption = '', fileName, mimetype, ptt = mediaType === 'audio', beforeSend } = options;
  switch (mediaType) {
    case 'image':
      return sendImage(sock, phone, mediaPath, caption, { beforeSend });
    case 'video':
      return sendVideo(sock, phone, mediaPath, caption, { beforeSend });
    case 'audio':
      return sendAudio(sock, phone, mediaPath, ptt, mimetype, { beforeSend });
    case 'document':
      return sendDocument(sock, phone, mediaPath, fileName, mimetype, { beforeSend });
    case 'sticker':
      return sendSticker(sock, phone, mediaPath, { beforeSend });
    case 'product':
    case 'catalog': {
      // 1. Try sending authentic native WhatsApp product card (Baileys productMessage)
      try {
        const baileysCommerceAdapter = require('../../commerce/BaileysCommerceAdapter');
        const jid = ensureWhatsAppJid(phone);
        const resolvedJid = await resolveRegisteredJid(sock, jid, { requireRegistered: true });
        await checkBeforeSend(beforeSend);

        const lines = (caption || '').split('\n').map((l) => l.trim()).filter(Boolean);
        const productTitle = (
          options?.title ||
          lines.find((l) => l.startsWith('*') && !l.includes('[CATÁLOGO') && !l.includes('━━━━'))?.replace(/\*/g, '') ||
          String(fileName || 'Produto WhatsApp').replace(/\.[^.]+$/, '')
        ).trim();

        let parsedPrice = options?.price;
        if (!parsedPrice && caption) {
          const match = caption.match(/Valor:\*?\s*R\$\s*([0-9.,]+)/i);
          if (match) {
            parsedPrice = parseFloat(match[1].replace(/\./g, '').replace(',', '.'));
          }
        }

        const prodId = String(options?.productId || options?.code || fileName || 'prod').replace(/\.[^.]+$/, '');
        const productData = {
          productId: prodId,
          name: productTitle,
          title: productTitle,
          description: options?.description || caption || '',
          price: parsedPrice || 0,
          currency: options?.currency || 'BRL',
          images: mediaPath ? [mediaPath] : [],
          productImage: mediaPath,
          code: options?.code || prodId,
        };

        markPendingSystemOutbound(resolvedJid, phone);
        const nativeRes = await baileysCommerceAdapter.sendProduct(sock, resolvedJid, productData, {
          caption: caption || undefined,
        });

        if (nativeRes?.key?.id) {
          registerSystemOutbound(nativeRes, resolvedJid, phone);
          return nativeRes;
        }
      } catch (nativeErr) {
        console.warn('[WHATSAPP-SEND] Native product card dispatch error:', nativeErr.message);
      }

      // 2. High-fidelity image message with complete caption
      if (mediaPath) {
        try {
          return await sendImage(sock, phone, mediaPath, caption || '', { beforeSend });
        } catch (imgErr) {
          console.warn('[WHATSAPP-SEND] sendImage for product failed:', imgErr.message);
        }
      }

      // 3. Fallback to text
      const fallbackText = caption && mediaPath ? `${caption}\n${mediaPath}` : (caption || String(mediaPath || ''));
      return sendMessage(sock, phone, fallbackText, { beforeSend });
    }
    default:
      throw new Error('Unsupported mediaType. Use image, video, audio, document, sticker, product, or catalog.');
  }
}

module.exports = {
  ensureSocket,
  isPendingSystemOutbound,
  isWhatsAppConnected,
  markPendingSystemOutbound,
  resolveRegisteredJid,
  sendAudio,
  sendDocument,
  sendImage,
  sendMediaMessage,
  sendMessage,
  sendSticker,
  sendVideo,
  sendWithRetry,
};
