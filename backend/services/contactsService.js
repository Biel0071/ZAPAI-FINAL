const {
  deduplicateCanonicalConversations,
  isArchivedRow,
  isGroupRow,
  isSystemBroadcastRow,
} = require('./canonicalContactMetrics');
const { classifyLeadTemperature } = require('./geo/brazilDddMetadata');

function toContact(row = {}) {
  const mappedPhone = String(row.mapped_phone || row.mappedPhone || '').trim();
  const resolvedFallback = String(row.resolved_phone || row.resolvedPhone || '').trim();
  let resolvedPhone = mappedPhone && !mappedPhone.toLowerCase().includes('@lid')
    ? mappedPhone
    : (row.phone || resolvedFallback || '');
  let rawLid = row.lid || null;

  if (resolvedPhone) {
    const cleanPhone = String(resolvedPhone).replace(/\D/g, '');
    if (String(resolvedPhone).includes('@lid') || cleanPhone.length >= 14) {
      rawLid = cleanPhone;
      if (global.lidToPhoneMap && global.lidToPhoneMap.has(cleanPhone)) {
        resolvedPhone = global.lidToPhoneMap.get(cleanPhone);
      }
    }
  }

  const archived = isArchivedRow(row);
  const normalizedStatus = archived
    ? 'archived'
    : String(row.status || 'open').trim() || 'open';

  return {
    id: String(row.contact_id || row.lead_id || row.id || resolvedPhone || '').trim(),
    conversationId: String(row.id || row.conversationId || '').trim(),
    name: String(row.contactName || row.contact_name || row.name || resolvedPhone || 'Contato').trim(),
    phone: String(resolvedPhone || '').trim(),
    lid: rawLid ? String(rawLid).trim() : null,
    archived,
    status: normalizedStatus,
    isGroup: isGroupRow(row) || String(row.remote_jid || row.remoteJid || row.chatId || resolvedPhone).endsWith('@g.us'),
    tags: Array.isArray(row.tags) ? row.tags : [],
    lead_temperature: classifyLeadTemperature(row),
    funnel_stage: String(row.funnel_stage || '').trim(),
    lastMessage: String(row.lastMessage || row.last_message || '').trim(),
    lastMessageAt: row.lastMessageAt || row.last_message_at || null,
    updatedAt: row.lastMessageAt || row.last_message_at || row.updatedAt || row.updated_at || row.createdAt || row.created_at || null,
    unread: Number(row.unreadCount || row.unread_count || row.unread || 0),
    sessionId: String(row.session_id || row.sessionId || '').trim(),
    remoteJid: String(row.remote_jid || row.remoteJid || row.chatId || '').trim(),
    geo_city: row.geo_city || null,
    geo_state: row.geo_state || null,
    geo_cep: row.geo_cep || null,
    geo_street: row.geo_street || null,
    geo_precision: row.geo_precision || null,
  };
}

function listContactsFromConversations(conversations = [], options = {}) {
  const canonical = deduplicateCanonicalConversations(
    (Array.isArray(conversations) ? conversations : []).filter((c) => !isSystemBroadcastRow(c)),
    options
  );
  return canonical
    .map((conversation) => toContact(conversation))
    .filter((contact) => Boolean(contact.conversationId || contact.phone || contact.id));
}

module.exports = {
  toContact,
  listContactsFromConversations,
};
