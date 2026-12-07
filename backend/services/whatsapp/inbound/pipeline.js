/**
 * Inbound message pipeline: media download, extraction, dedupe, persistence.
 * Extracted from whatsappService.legacy.js (Phase 2b-5).
 *
 * Exports:
 *   - downloadMedia(mediaMessage, mediaType): fetches media via Baileys and
 *     the enterprise media service, returning a normalized descriptor.
 *   - extractIncomingMessage(messageData): normalizes a raw Baileys upsert
 *     payload into the internal message shape.
 *   - formatInboundSavedMessage(result, fallback): normalizes the DB-saved
 *     message into the realtime contract.
 *   - buildRealtimeDeduplicationKey / shouldProcessRealtimeMessage: per
 *     -session ring buffer dedupe.
 *   - shouldProcessGlobalMessageId: unified TTL-based dedupe (bugfix #3).
 *   - persistRealtimeMessage / persistInboundMessageFallback: DB persistence
 *     helpers used by the realtime listener.
 *
 * `MAX_RECENT_MESSAGE_IDS` is duplicated from the legacy constant; when the
 * legacy file no longer uses it we can collapse the duplication.
 */


const conversationRepository = require('../../../src/data/repositories/conversationRepository');
const messageRepository = require('../../../src/data/repositories/messageRepository');
const messageDedupeService = require('../../messageDedupeService');
const enterpriseMessageService = require('../../enterprise/message-service');
const enterpriseMediaService = require('../../enterprise/media-service');
const { normalizePhone } = require('../shared/identifiers');
const lidMapper = require('../shared/lidMapper');

function extractMessageLidPairs(messageData = {}) {
  const key = messageData?.key || {};
  const pairs = [];

  const remoteJid = String(key.remoteJid || '').trim();
  const senderLid = String(key.senderLid || '').trim();
  const senderPn = String(key.senderPn || '').trim();
  const participant = String(key.participant || messageData?.participant || '').trim();
  const participantLid = String(key.participantLid || '').trim();
  const participantPn = String(key.participantPn || '').trim();

  const resolvedSenderLid = senderLid.endsWith('@lid')
    ? senderLid
    : (remoteJid.endsWith('@lid') ? remoteJid : '');
  const resolvedSenderPn = senderPn.endsWith('@s.whatsapp.net')
    ? senderPn
    : (remoteJid.endsWith('@s.whatsapp.net') ? remoteJid : '');
  if (resolvedSenderLid && resolvedSenderPn) {
    pairs.push([resolvedSenderLid, resolvedSenderPn]);
  }

  const resolvedParticipantLid = participantLid.endsWith('@lid')
    ? participantLid
    : (participant.endsWith('@lid') ? participant : '');
  const resolvedParticipantPn = participantPn.endsWith('@s.whatsapp.net')
    ? participantPn
    : (participant.endsWith('@s.whatsapp.net') ? participant : '');
  if (resolvedParticipantLid && resolvedParticipantPn) {
    pairs.push([resolvedParticipantLid, resolvedParticipantPn]);
  }

  return pairs;
}
const { toUnixMillis } = require('../shared/time');
const {
  extractMessageText,
  getMediaDescriptor,
  unwrapMessageContent,
} = require('./parser');
const {
  buildMediaUrl,
  normalizeRealtimeMediaType,
} = require('../media/url');

const MAX_RECENT_MESSAGE_IDS = 500;

async function downloadMedia(mediaMessage, mediaType, companyId) {
  if (!mediaMessage || !mediaType) {
    return null;
  }

  const scopedCompanyId = String(companyId || '').trim();
  if (!scopedCompanyId) throw new Error('Empresa da sessão não validada para baixar mídia.');

  try {
    const { downloadContentFromMessage, downloadMediaMessage } = await import('@whiskeysockets/baileys');

    const downloaded = await enterpriseMediaService.downloadFromWhatsApp({
      downloadContentFromMessage,
      downloadMediaMessage,
      mediaMessage,
      mediaType,
      tenantId: scopedCompanyId,
      // History jobs are bounded independently of realtime media handling.
      maxBytes: 25 * 1024 * 1024,
    });

    if (!downloaded) {
      console.warn(`[MEDIA] downloadFromWhatsApp returned null for type=${mediaType}`);
      return null;
    }

    const absoluteUrl = buildMediaUrl(downloaded.url || downloaded.filePath || '');
    console.log(`[MEDIA] Downloaded ${mediaType}: ${absoluteUrl}`);

    return {
      ...downloaded,
      type: normalizeRealtimeMediaType(downloaded.type || mediaType),
      url: absoluteUrl || null,
    };
  } catch (error) {
    console.error(`[MEDIA] Failed to download ${mediaType}:`, error?.message || error);
    return null;
  }
}

async function extractIncomingMessage(messageData = {}, options = {}) {
  const scopedCompanyId = String(options.companyId || '').trim();
  if (!scopedCompanyId) throw new Error('Empresa da sessão não validada.');
  const phone = messageData.key?.remoteJid;
  const name = messageData.pushName || 'Unknown';
  const receivedAt = new Date().toISOString();
  const sourceTimestamp = Number(messageData.messageTimestamp);
  const timestamp = Number.isFinite(sourceTimestamp) && sourceTimestamp > 0
    ? new Date(sourceTimestamp * 1000).toISOString()
    : receivedAt;
  const isGroup = String(phone || '').endsWith('@g.us');
  const participant = isGroup
    ? (messageData.key?.participant || messageData.participant || messageData.pushName || null)
    : null;

  if (!phone || (!phone.endsWith('@s.whatsapp.net') && !phone.endsWith('@g.us') && !phone.endsWith('@lid'))) {
    return null;
  }

  const lidPairs = extractMessageLidPairs(messageData);
  const phoneBase = String(phone).trim().toLowerCase().split('@')[0].split(':')[0];
  let directResolvedPhone = null;
  for (const [lidJid, pnJid] of lidPairs) {
    lidMapper.saveMapping(lidJid, pnJid, scopedCompanyId).catch(() => {});
    const lidBase = String(lidJid).trim().toLowerCase().split('@')[0].split(':')[0];
    if (String(phone).trim() === lidJid || (phoneBase && phoneBase === lidBase)) {
      directResolvedPhone = normalizePhone(pnJid);
    }
  }

  const normalizedMessage = unwrapMessageContent(messageData.message || {});
  const { mediaMessage, mediaType } = getMediaDescriptor(normalizedMessage);
  const text = extractMessageText(messageData);
  const skipMediaDownload = Boolean(options.skipMediaDownload);
  let mediaInfo = null;

  if (mediaMessage && !skipMediaDownload) {
    try {
      mediaInfo = await downloadMedia(mediaMessage, mediaType, options.companyId);
    } catch (error) {
      console.error('[PIPELINE] Media download failed during extraction:', error?.message || error);
    }
  }

  const mediaPath = mediaInfo?.filePath || null;
  const mediaUrl = mediaInfo?.url || null;

  return {
    companyId: scopedCompanyId,
    externalMessageId: messageData.key?.id || null,
    remoteJid: messageData.key?.remoteJid || null,
    receivedAt,
    fileName: mediaInfo?.fileName || mediaMessage?.fileName || null,
    isGroup,
    mediaPath,
    mediaUrl,
    mediaType,
    mimeType: mediaInfo?.mimeType || mediaMessage?.mimetype || null,
    name,
    participant,
    phone: isGroup ? phone : (directResolvedPhone || normalizePhone(phone)),
    size: mediaInfo?.size || (mediaMessage?.fileLength ? Number(mediaMessage.fileLength) : null),
    text,
    timestamp: new Date(timestamp).toISOString(),
    type: mediaInfo?.type || mediaType || 'text',
    hash: mediaInfo?.hash || null,
  };
}

function formatInboundSavedMessage(result = {}, fallback = {}) {
  if (!result?.message) {
    return null;
  }

  return {
    ...result.message,
    content: result.message.content || result.message.text || fallback.text || '',
    conversationId:
      result.message.conversationId ||
      result.conversation?.id ||
      fallback.conversationId ||
      null,
    createdAt: result.message.createdAt || result.message.timestamp || new Date().toISOString(),
    fromMe:
      typeof result.message.fromMe === 'boolean'
        ? result.message.fromMe
        : result.message.from === 'agent',
    phone: result.message.phone || fallback.phone || null,
    status: result.message.status || 'received',
    text: result.message.text || result.message.content || fallback.text || '',
    timestamp:
      result.message.timestamp ||
      result.message.createdAt ||
      fallback.timestamp ||
      new Date().toISOString(),
    whatsappMessageId: fallback.id || null,
    mediaPath: result.message.mediaPath || fallback.mediaPath || null,
    mediaType: result.message.mediaType || result.message.type || fallback.mediaType || fallback.type || null,
    mimeType: result.message.mimeType || fallback.mimeType || null,
    fileName: result.message.fileName || fallback.fileName || null,
    size: result.message.size || fallback.size || null,
    mediaUrl: result.message.mediaUrl || result.message.url || fallback.mediaUrl || fallback.url || null,
    url: result.message.url || result.message.mediaUrl || fallback.url || fallback.mediaUrl || null,
  };
}

function buildRealtimeDeduplicationKey(incomingMessage = {}, fallbackChatId = '') {
  const messageId = incomingMessage?.key?.id;

  if (messageId) {
    return messageId;
  }

  const chatId = incomingMessage?.key?.remoteJid || fallbackChatId;
  const timestamp = toUnixMillis(incomingMessage?.messageTimestamp || Date.now());
  const messageType = Object.keys(unwrapMessageContent(incomingMessage?.message || {}))[0] || 'unknown';
  const text = extractMessageText(incomingMessage?.message || '').slice(0, 64);

  return `${chatId}:${timestamp}:${messageType}:${text}`;
}

function shouldProcessRealtimeMessage(session, dedupeKey) {
  if (!session || !dedupeKey) {
    return true;
  }

  if (!session.recentMessageIds) {
    session.recentMessageIds = new Set();
    session.recentMessageOrder = [];
  }

  if (session.recentMessageIds.has(dedupeKey)) {
    return false;
  }

  session.recentMessageIds.add(dedupeKey);
  session.recentMessageOrder.push(dedupeKey);

  if (session.recentMessageOrder.length > MAX_RECENT_MESSAGE_IDS) {
    const removedMessageId = session.recentMessageOrder.shift();

    if (removedMessageId) {
      session.recentMessageIds.delete(removedMessageId);
    }
  }

  return true;
}

function shouldProcessGlobalMessageId(messageId = '') {
  // Bugfix#3: unified TTL-based dedupe shared with messagesController.
  return messageDedupeService.markSeen('inbound_event', messageId);
}

async function persistRealtimeMessage({ incomingMessage, sessionId, companyId }) {
  const scopedCompanyId = String(companyId || '').trim();
  if (!scopedCompanyId) throw new Error('Empresa da sessão não validada para persistência realtime.');
  const payload = await extractIncomingMessage(incomingMessage, { companyId: scopedCompanyId });

  if (!payload?.phone || (!payload.text && !payload.mediaType)) {
    return null;
  }

  if (payload.mediaType) {
    console.log(`[MEDIA] [MEDIA_RECEIVED] Inbound media detected: type=${payload.mediaType} mimeType=${payload.mimeType}`);
    console.log(`[MEDIA] [MEDIA_PATH] File path: ${payload.mediaPath}`);
    console.log(`[MEDIA] [MEDIA_URL] URL: ${payload.mediaUrl}`);
    console.log(`[MEDIA] [MEDIA_STATUS] Download status: ${payload.mediaPath ? 'SUCCESS' : 'FAILED'}`);
  }

  return enterpriseMessageService.persistInboundMessage({
    companyId: payload.companyId,
    externalMessageId: payload.externalMessageId,
    fileName: payload.fileName,
    fromMe: Boolean(incomingMessage.key?.fromMe),
    mediaPath: payload.mediaPath,
    mediaType: payload.mediaType,
    mimeType: payload.mimeType,
    name: payload.name,
    participant: payload.participant,
    phone: payload.phone,
    remoteJid: payload.remoteJid,
    sessionId,
    size: payload.size,
    status: incomingMessage.key?.fromMe ? 'sent' : 'received',
    text: payload.text,
    receivedAt: payload.receivedAt,
    timestamp: payload.timestamp,
    type: payload.type,
    url: payload.mediaUrl || payload.mediaPath,
    hash: payload.hash || null,
  });
}

async function persistInboundMessageFallback(sessionId, incomingMessage, debugPayload, companyId) {
  const scopedCompanyId = String(companyId || '').trim();
  if (!scopedCompanyId) throw new Error('Empresa da sessão não validada para persistência de fallback.');
  const phone = debugPayload.phone;

  if (!phone) {
    return null;
  }

  const { mediaType } = getMediaDescriptor(incomingMessage?.message || {});
  const parsedText = extractMessageText(incomingMessage);
  if (!mediaType && !parsedText) {
    return null;
  }

  const resolvedType = mediaType || 'text';
  const text = parsedText || (resolvedType !== 'text' ? `[${resolvedType}]` : '');

  const conversation = await conversationRepository.findOrCreateConversationByPhone({
    companyId: scopedCompanyId,
    contactName: incomingMessage.pushName || phone,
    lastMessage: text,
    lastMessageType: resolvedType,
    phone,
    sessionId,
    aiEnabled: true,
  });

  if (conversation && conversation.aiEnabled === false) {
    console.log('[InboundPipeline] AI remains OFF for conversation ' + phone + '; inbound message persisted without re-enabling automation.');
  }

  const savedMessage = await messageRepository.create({
    companyId: scopedCompanyId,
    content: text,
    conversationId: conversation.id,
    createdAt: new Date(debugPayload.timestamp).toISOString(),
    fromMe: false,
    messageType: resolvedType,
    phone,
    sessionId,
    status: 'received',
  });

  if (!savedMessage) {
    throw new Error('Failed to persist incoming message');
  }

  // eslint-disable-next-line no-console
  console.log('MESSAGE SAVED', savedMessage);

  const nowIso = new Date().toISOString();
  const isGroupChat = String(conversation.remote_jid || conversation.remoteJid || phone || '').endsWith('@g.us');
  const updatedConversation = await conversationRepository.updateConversationState(
    conversation.id,
    {
      lastMessage: text,
      lastMessageType: resolvedType,
      lastMessageAt: nowIso,
      last_message_at: nowIso,
      session_id: sessionId,
      status: 'open',
      ...(!isGroupChat ? { archived: false, archived_at: null } : {}),
      unreadCount: (Number(conversation.unreadCount) || 0) + 1,
    },
    scopedCompanyId
  );

  return {
    conversation: updatedConversation || conversation,
    message: savedMessage,
  };
}

module.exports = {
  MAX_RECENT_MESSAGE_IDS,
  buildRealtimeDeduplicationKey,
  downloadMedia,
  extractIncomingMessage,
  extractMessageLidPairs,
  formatInboundSavedMessage,
  persistInboundMessageFallback,
  persistRealtimeMessage,
  shouldProcessGlobalMessageId,
  shouldProcessRealtimeMessage,
};
