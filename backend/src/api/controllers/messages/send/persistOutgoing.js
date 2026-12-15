/**
 * Persist an outbound message (DB + in-memory store updates).
 * Extracted from controllers/messagesController.js (Phase 2b-3b).
 */

const sessionManager = require('../../../../../services/sessionManager');
const conversationRepository = require('../../../../data/repositories/conversationRepository');
const messageRepository = require('../../../../data/repositories/messageRepository');
const { toExactMessageText } = require('../shared');

function getMessagePreviewLabel(mediaType) {
  switch (String(mediaType || '').toLowerCase()) {
    case 'image':
      return 'Imagem';
    case 'video':
      return 'Vídeo';
    case 'audio':
      return 'Áudio';
    case 'document':
    case 'file':
      return 'Documento';
    case 'sticker':
      return 'Sticker';
    default:
      return 'Mídia';
  }
}

async function ensureConversationForMessage({ companyId, contactId, conversationId, mediaType, name, phone, sessionId, text }) {
  const rawJid = phone || '';
  const rawLid = rawJid.includes('@lid') ? rawJid : '';
  const { normalizePhone } = require('../../../../../services/whatsapp/shared/identifiers');
  const normalizedPhone = normalizePhone(phone);
  console.log(`[CONVERSATION-UPSERT-KEY] OUTBOUND Message - Raw JID: "${rawJid}", Raw LID: "${rawLid}", Normalized Canonical Phone Key: "${normalizedPhone}"`);

  if (conversationId) {
    const existingConversation = await conversationRepository.getConversationById(conversationId, companyId);
    if (existingConversation) {
      if (String(existingConversation.company_id || existingConversation.companyId) !== String(companyId)) throw new Error('Conversation belongs to another company.');
      return existingConversation;
    }
    throw new Error('Conversation not found in this company.');
  }

  if (contactId) {
    const numericContactId = Number(contactId);
    if (Number.isSafeInteger(numericContactId) && numericContactId <= 2147483647) {
      try {
        const existingConversation = await conversationRepository.getConversationByContact(contactId, companyId, sessionId);
        if (existingConversation) {
          return existingConversation;
        }
      } catch (err) {
        console.warn(`[CONVERSATION-UPSERT] Failed to lookup conversation by contactId ${contactId}:`, err.message);
      }
    }
  }

  return conversationRepository.findOrCreateConversationByPhone({
    companyId: companyId || process.env.DEFAULT_COMPANY_ID || 'default',
    contactName: name || normalizedPhone,
    lastMessage: text || '',
    lastMessageType: mediaType || 'text',
    phone: normalizedPhone,
    sessionId,
  });
}

async function persistOutgoingMessageRecord(store, payload) {
  const conversation = await ensureConversationForMessage(payload);
  const exactText = toExactMessageText(payload.text);
  const messagePreview = exactText || getMessagePreviewLabel(payload.mediaType);
  const savedMessage = await messageRepository.create({
    companyId: payload.companyId || conversation.companyId || conversation.company_id,
    origin: payload.source === 'campaign_flow' || payload.source === 'campaign' ? 'campaign' :
      payload.source === 'ai' ? 'ai' : payload.source === 'human' ? 'human' : 'unknown',
    content: exactText || '',
    conversationId: conversation.id,
    createdAt: new Date().toISOString(),
    fromMe: true,
    mediaPath: payload.mediaPath || null,
    messageType: payload.mediaType || 'text',
    phone: payload.phone,
    sessionId: payload.sessionId || sessionManager.DEFAULT_SESSION,
    status: payload.status || 'sent',
    sender: payload.source === 'ai' ? 'ai' : 'agent',
    direction: 'outgoing',
    whatsappMessageId: payload.whatsappMessageId || null,
    remoteJid: payload.remoteJid || null,
    participantJid: payload.participantJid || null,
  });

  if (!savedMessage) {
    return null;
  }

  const updateFields = {
    lastMessage: messagePreview,
    lastMessageType: payload.mediaType || 'text',
    last_message_at: new Date().toISOString(),
    status: 'open',
    unreadCount: 0,
    updatedAt: new Date().toISOString(),
  };

  const isHumanReply = !['ai', 'campaign', 'campaign_flow'].includes(String(payload.source || '').toLowerCase());
  const wasNeedingHuman = Boolean(
    conversation.aiEnabled === false ||
    conversation.ai_enabled === false ||
    conversation.status === 'pending_human' ||
    conversation.funnel_stage === 'intervencao_humana' ||
    (Array.isArray(conversation.tags) && conversation.tags.some((t) =>
      ['intervencao_humana', 'precisa_humano', 'delirio_evitado', 'atencao_humana', 'needs_human', 'ai_paused'].some((k) => String(t).toLowerCase().includes(k))
    ))
  );

  let previousCanonicalStage = conversation.funnel_stage || conversation.funnelStage || 'new_lead';
  let resolvedOutboundStage = null;
  if (payload.source !== 'ai') {
    const salesFunnel = require('../../../../../services/salesFunnel');
    const normalizedBase = salesFunnel.normalizeFunnelStage(previousCanonicalStage);
    previousCanonicalStage = normalizedBase;
    const effectiveBase = normalizedBase === 'intervencao_humana' ? 'interested' : normalizedBase;
    const nextStage = exactText
      ? salesFunnel.getNextFunnelStage(effectiveBase, {}, exactText, { direction: 'outbound' })
      : effectiveBase;
    const cleanedNonHumanTags = Array.isArray(conversation.tags)
      ? conversation.tags.filter((t) => {
          const l = String(t).toLowerCase();
          return !['intervencao_humana', 'precisa_humano', 'delirio_evitado', 'atencao_humana', 'needs_human', 'intervenção', 'intervencao'].some((k) => l.includes(k));
        })
      : [];
    const nextTags = salesFunnel.mergeCanonicalLeadTags(cleanedNonHumanTags, {
      funnelStage: nextStage,
      temperature: conversation.lead_temperature || null,
    });
    updateFields.tags = nextTags;
    if (nextStage !== normalizedBase || normalizedBase === 'intervencao_humana') {
      updateFields.funnel_stage = nextStage;
      resolvedOutboundStage = nextStage;
    }
  }

  const updatedConversation = await conversationRepository.updateConversationState(
    conversation.id,
    updateFields,
    payload.companyId
  );

  if (store?.messages) {
    store.messages.push(savedMessage);
  }

  if (store?.conversations && updatedConversation) {
    const existingIndex = store.conversations.findIndex(
      (item) => item.id === updatedConversation.id
    );

    if (existingIndex >= 0) {
      store.conversations[existingIndex] = updatedConversation;
    } else {
      store.conversations.push(updatedConversation);
    }
  }

  if (resolvedOutboundStage && resolvedOutboundStage !== previousCanonicalStage && !payload.deferDeliveryEffects) {
    const effectiveCompanyId = payload.companyId || conversation.companyId || conversation.company_id || 'default';
    const effectiveSessionId = payload.sessionId || conversation.sessionId || conversation.session_id || sessionManager.DEFAULT_SESSION;
    setImmediate(() => {
      try {
        const ioRef = store?.io || global.io;
        if (updatedConversation) ioRef?.emit('conversation_updated', updatedConversation);
        ioRef?.emit('funnel_updated', { conversationId: conversation.id, funnel_stage: resolvedOutboundStage, phone: payload.phone });
        const labelsSync = require('../../../../../services/whatsapp/labelsSync');
        void labelsSync.syncFunnelStageToWhatsAppLabel({
          companyId: effectiveCompanyId,
          sessionId: effectiveSessionId,
          phone: payload.phone,
          funnelStage: resolvedOutboundStage,
          io: ioRef,
        }).catch(() => {});
      } catch (_) {}
    });
  }

  // Real-time continuous evolution from human Inbox replies (non-blocking)
  if (isHumanReply && exactText && exactText.length >= 4) {
    const effectiveCompanyId = payload.companyId || conversation.companyId || conversation.company_id || 'default';
    const effectiveSessionId = payload.sessionId || conversation.sessionId || conversation.session_id || sessionManager.DEFAULT_SESSION;
    setImmediate(async () => {
      try {
        const experienceEngine = require('../../../../ai/evolutionary/experienceEngine');
        const interventionRes = await experienceEngine.registerHumanIntervention({
          conversationId: conversation.id,
          companyId: effectiveCompanyId,
          sessionId: effectiveSessionId,
          humanText: exactText,
          reason: wasNeedingHuman ? 'human_inbox_resolution' : 'operator_reply',
        });

        let lastCustomerUtterance = '';
        if (wasNeedingHuman || interventionRes?.skipped === 'experience_not_found') {
          try {
            const { query } = require('../../../../infrastructure/config/database');
            const lastIn = await query(
              `SELECT COALESCE(content, text, '') AS body
               FROM messages
               WHERE conversation_id = $1 AND company_id = $2 AND from_me = FALSE
               ORDER BY COALESCE(timestamp, created_at) DESC, id DESC
               LIMIT 1`,
              [conversation.id, effectiveCompanyId]
            );
            lastCustomerUtterance = String(lastIn.rows?.[0]?.body || '').trim();
          } catch (_) {}
        }

        if (interventionRes?.skipped === 'experience_not_found' && wasNeedingHuman && lastCustomerUtterance) {
          const expId = await experienceEngine.recordExperienceEvent({
            conversationId: conversation.id,
            leadId: conversation.lead_id || conversation.leadId || null,
            companyId: effectiveCompanyId,
            customerUtterance: lastCustomerUtterance,
            intentDetected: 'human_takeover',
            strategyApplied: 'human_inbox_resolution',
            aiReply: exactText,
            metadata: {
              agentKey: conversation.agent_name || 'default',
              sessionId: effectiveSessionId,
              provenance: 'human_inbox_reply',
            },
          });
          if (expId) {
            await experienceEngine.registerHumanIntervention({
              conversationId: conversation.id,
              companyId: effectiveCompanyId,
              sessionId: effectiveSessionId,
              humanText: exactText,
              reason: 'human_inbox_resolution',
            });
          }
        }

        if (wasNeedingHuman && lastCustomerUtterance) {
          const agentMemoryGraphService = require('../../../../../services/agentMemoryGraphService');
          await agentMemoryGraphService.learnFromInteraction({
            agentKey: conversation.agent_name || 'default',
            companyId: effectiveCompanyId,
            contact: {
              phone: payload.phone,
              name: payload.name || conversation.name || payload.phone,
              conversationId: conversation.id,
            },
            message: lastCustomerUtterance,
            reply: exactText,
          }).catch(() => {});
        }
      } catch (_) {
        // Never block outbound message delivery on background learning failure
      }
    });
  }

  try {
    const { syncEngine } = require('../../../../../services/sync');
    if (!payload.deferDeliveryEffects) syncEngine.dispatch('message.sent', {
      messageId: savedMessage.id,
      conversationId: conversation.id,
      phone: payload.phone,
      text: savedMessage.content,
      tenantId: payload.companyId || 'default',
    });
  } catch (_) {}

  return {
    conversation: updatedConversation || conversation,
    message: savedMessage,
  };
}

module.exports = {
  ensureConversationForMessage,
  persistOutgoingMessageRecord,
};
