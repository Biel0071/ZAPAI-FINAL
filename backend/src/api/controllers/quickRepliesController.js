const { randomUUID } = require('crypto');
const quickReplyService = require('../../../services/quickReplyService');
const outboundQueueService = require('../../../services/outboundQueueService');
const flowTrackerService = require('../../../services/flowTrackerService');
const messageDedupeService = require('../../../services/messageDedupeService');
const { resolveOutboundContext } = require('./messages/shared');

function company(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  return companyId;
}

function fail(res, error, message) {
  console.error('[QUICK_REPLY]', error.code || error.message);
  return res.status(error.status || 503).json({ success: false, code: error.code, error: error.status ? error.message : message });
}

async function listQuickReplies(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const userRole = req.userRole || req.user?.role || req.authRole || req.headers['x-user-role'];
    return res.status(200).json(await quickReplyService.listQuickReplies({
      companyId,
      category: req.query?.category,
      search: req.query?.search,
      sessionId: req.query?.sessionId,
      role: userRole,
    }));
  } catch (error) { return fail(res, error, 'Não foi possível carregar as respostas rápidas.'); }
}

async function getQuickReplyCategories(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try { return res.status(200).json(await quickReplyService.getQuickReplyCategories(companyId)); }
  catch (error) { return fail(res, error, 'Não foi possível carregar as categorias.'); }
}

async function saveQuickReplyCategory(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const body = req.body || {};
    return res.status(200).json(await quickReplyService.saveQuickReplyCategory(companyId, body.category, { emoji: body.emoji, color: body.color }));
  }
  catch (error) { return fail(res, error, 'Não foi possível salvar as categorias.'); }
}

async function createQuickReply(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const { id, ...payload } = req.body || {};
    return res.status(201).json(await quickReplyService.createQuickReply({ ...payload, companyId }));
  } catch (error) { return fail(res, error, 'Não foi possível salvar a resposta rápida. Tente novamente.'); }
}

async function updateQuickReply(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const updated = await quickReplyService.updateQuickReply(String(req.params.id || ''), req.body || {}, companyId);
    return updated ? res.status(200).json(updated) : res.status(404).json({ error: 'Resposta rápida não encontrada.' });
  } catch (error) { return fail(res, error, 'Não foi possível atualizar a resposta rápida. Tente novamente.'); }
}

async function deleteQuickReply(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const removed = await quickReplyService.removeQuickReply(String(req.params.id || ''), companyId);
    return removed ? res.status(200).json({ success: true }) : res.status(404).json({ error: 'Resposta rápida não encontrada.' });
  } catch (error) { return fail(res, error, 'Não foi possível excluir a resposta rápida.'); }
}

async function executeQuickReplyFlow(req, res) {
  let intentKey;
  try {
    const context = await resolveOutboundContext(req);
    const allFlows = await quickReplyService.listQuickReplies({ companyId: context.companyId });
    const flow = allFlows.find(item => String(item.id) === String(req.params.id));
    if (!flow) return res.status(404).json({ success: false, error: 'Resposta rápida não encontrada nesta empresa.' });
    const rawSteps = typeof quickReplyService.resolveExecutableSteps === 'function'
      ? quickReplyService.resolveExecutableSteps(flow, allFlows, req.body?.steps)
      : (Array.isArray(req.body?.steps) && req.body.steps.length
          ? req.body.steps
          : (Array.isArray(flow.steps) && flow.steps.length
              ? flow.steps
              : Array.isArray(flow.items) && flow.items.length
                ? flow.items
                : [{ type: flow.mediaType || (flow.mediaUrl ? 'image' : 'text'), value: flow.mediaUrl || flow.content || flow.text || '', caption: flow.content || flow.text || '', filename: flow.filename }]));
    if (!rawSteps.length || rawSteps.length > 100) return res.status(400).json({ success: false, error: 'O fluxo deve conter entre 1 e 100 etapas.' });
    const sendId = String(req.body?.sendId || '').trim() || randomUUID();
    const scope = { companyId: context.companyId, sessionId: context.targetSessionName, conversationId: context.conversationId, phone: context.normalizedPhone };
    const overrideDelay = req.body?.overrideDelayMs;
    if (overrideDelay !== undefined && (!Number.isFinite(Number(overrideDelay)) || Number(overrideDelay) < 0 || Number(overrideDelay) > 60000)) {
      return res.status(400).json({ success: false, error: 'Intervalo inválido. Use de 0 a 60.000 ms.' });
    }
    let cumulativeDelay = 0;
    const now = Date.now();
    const formatTags = (tmpl) => {
      const phone = String(context.normalizedPhone || context.phone || '');
      const name = String(context.contactName || context.name || '').trim();
      const firstName = name ? name.split(/\s+/)[0] : 'cliente';
      const hour = new Date().getHours();
      const periodoDia = hour >= 5 && hour < 12 ? 'dia' : hour >= 12 && hour < 18 ? 'tarde' : 'noite';
      const saudacao = hour >= 5 && hour < 12 ? 'Bom dia' : hour >= 12 && hour < 18 ? 'Boa tarde' : 'Boa noite';
      return String(tmpl || '')
        .replace(/(?:\{\{\s*nome\s*\}\}|#nome\b)/gi, name || 'cliente')
        .replace(/(?:\{\{\s*primeironome\s*\}\}|#primeironome\b)/gi, firstName)
        .replace(/(?:\{\{\s*(?:numero|telefone)\s*\}\}|#(?:numero|telefone)\b)/gi, phone)
        .replace(/(?:\{\{\s*periodo[-_]dia\s*\}\}|#periodo[-_]dia\b)/gi, periodoDia)
        .replace(/(?:\{\{\s*sauda[çc][ãa]o\s*\}\}|#sauda[çc][ãa]o\b)/gi, saudacao)
        .replace(/(?:\{\{\s*mencionar[-_]todos\s*\}\}|#mencionar[-_]todos\b)/gi, '@todos')
        .replace(/(?:\{\{\s*empresa\s*\}\}|#empresa\b)/gi, context.company || '')
        .replace(/(?:\{\{\s*origem\s*\}\}|#origem\b)/gi, 'WhatsApp');
    };
    const isTestContext = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID) || process.argv.some(a => a.includes('test'));
    const payloads = rawSteps.map((step, index) => {
      const type = String(step.type || 'text').toLowerCase();
      const isText = type === 'text';
      const rawValue = String(step.value || (isText ? step.text : step.mediaUrl || step.fileUrl) || '').trim();
      const value = isText ? formatTags(rawValue) : rawValue;
      if (!value || !['text', 'image', 'audio', 'video', 'document', 'file', 'sticker'].includes(type)) {
        throw Object.assign(new Error('Etapa ' + (index + 1) + ' inválida. Revise a resposta rápida salva.'), { status: 400 });
      }
      const rawStepDelay = overrideDelay !== undefined
        ? Number(overrideDelay)
        : Number(step.delayMs ?? (step.delaySeconds !== undefined ? step.delaySeconds * 1000 : (step.delay ?? (index === 0 ? 0 : 4000))));
      if (!Number.isFinite(rawStepDelay) || rawStepDelay < 0 || rawStepDelay > 60000) {
        throw Object.assign(new Error('Intervalo da etapa ' + (index + 1) + ' inválido.'), { status: 400 });
      }

      let stepDelay = rawStepDelay;
      if (index > 0 && overrideDelay === undefined && step.delayMs === undefined && step.delaySeconds === undefined && step.delay === undefined) {
        stepDelay = 4000;
      }
      const jitterMs = (!isTestContext && index > 0) ? (Math.floor(Math.random() * 1200) + 500) : 0;
      cumulativeDelay += (stepDelay + jitterMs);

      let stepTypingMs = 0;
      if (step.typingMs !== undefined) {
        stepTypingMs = Math.min(Math.max(0, Number(step.typingMs)), 30000);
      } else if (step.typingSeconds !== undefined) {
        stepTypingMs = Math.min(Math.max(0, Number(step.typingSeconds) * 1000), 30000);
      } else if (!isTestContext) {
        if (type === 'audio') {
          stepTypingMs = 3000 + Math.floor(Math.random() * 1500);
        } else if (isText) {
          const charCount = value.length;
          stepTypingMs = Math.min(5500, Math.max(2000, 1500 + Math.floor(charCount * 30))) + Math.floor(Math.random() * 800);
        } else {
          stepTypingMs = 2000 + Math.floor(Math.random() * 1000);
        }
      }

      const stepCaption = step.caption ? formatTags(step.caption) : (step.text ? formatTags(step.text) : '');

      return {
        phone: context.targetJidOrPhone,
        sessionId: context.targetSessionName,
        companyId: context.companyId,
        text: isText ? value : stepCaption,
        correlationId: sendId + ':' + (index + 1),
        mediaType: isText ? undefined : type === 'file' ? 'document' : type,
        mediaPath: isText ? undefined : value,
        fileName: step.filename || step.fileName,
        viewOnce: Boolean(step.viewOnce),
        nextAttemptAt: new Date(now + cumulativeDelay).toISOString(),
        metadata: {
          flowId: flow.id,
          flowRunId: sendId,
          flowName: flow.title || 'Resposta rápida',
          stepId: step.id || 'step_' + (index + 1),
          currentStep: index + 1,
          totalSteps: rawSteps.length,
          stepDelayMs: stepDelay,
          delayMs: stepDelay,
          responseDelayMs: 0,
          typingMs: stepTypingMs,
          typingDelayMs: stepTypingMs,
          isFlowStep: true,
          source: 'quick_reply',
          isManual: true,
          isQuickReply: true,
          conversationId: context.conversationId,
          contactId: context.contactId,
          ptt: type === 'audio' ? step.ptt !== false : undefined,
          viewOnce: Boolean(step.viewOnce),
        },
        actions: step.actions,
      };
    });
    intentKey = JSON.stringify([scope.companyId, scope.sessionId, scope.conversationId || scope.phone, sendId]);
    if (!messageDedupeService.markSeen('quick_reply_intent', intentKey, 5 * 60000)) {
      const existing = outboundQueueService.findByCorrelation(sendId + ':1', scope.companyId, scope);
      if (existing) return res.status(200).json({ success: true, stepsCount: 0, duplicate: true, flowRunId: sendId });
      return res.status(409).json({ success: false, error: 'Este fluxo ainda está sendo preparado.' });
    }
    const flowScope = { chatId: context.normalizedPhone, ...scope, flowRunId: sendId };
    flowTrackerService.startFlow({ ...flowScope, flowName: flow.title || 'Resposta rápida', totalSteps: payloads.length, nextSendAt: new Date(payloads[0].nextAttemptAt).getTime(), stepDelaySeconds: Math.round(Number(payloads[0].metadata.stepDelayMs || 0) / 1000) });
    let enqueued;
    try {
      enqueued = await outboundQueueService.enqueueBatch(payloads);
    } catch (enqueueError) {
      flowTrackerService.cancelFlow(context.normalizedPhone, scope);
      throw enqueueError;
    }
    return res.status(200).json({ success: true, stepsCount: enqueued.length, flowRunId: sendId });
  } catch (error) {
    if (intentKey) messageDedupeService.forget('quick_reply_intent', intentKey);
    return fail(res, error, 'Não foi possível colocar o fluxo na fila. Tente novamente.');
  }
}

async function cancelQuickReplyFlow(req, res) {
  try {
    const context = await resolveOutboundContext(req, { requireConnected: false });
    const scope = { companyId: context.companyId, sessionId: context.targetSessionName, conversationId: context.conversationId, phone: context.normalizedPhone };
    const cancelled = await outboundQueueService.cancelFlowItems(scope);
    flowTrackerService.cancelFlow(context.normalizedPhone, scope);
    return res.status(200).json({ success: true, cancelled });
  } catch (error) { return fail(res, error, 'Não foi possível cancelar o fluxo.'); }
}

async function pauseQuickReplyFlow(req, res) {
  try {
    const context = await resolveOutboundContext(req, { requireConnected: false });
    const scope = { companyId: context.companyId, sessionId: context.targetSessionName, conversationId: context.conversationId, phone: context.normalizedPhone };
    const paused = await outboundQueueService.pauseFlowItems(scope);
    flowTrackerService.pauseFlow(context.normalizedPhone, scope);
    return res.status(200).json({ success: true, paused });
  } catch (error) { return fail(res, error, 'Não foi possível pausar o fluxo.'); }
}

async function resumeQuickReplyFlow(req, res) {
  try {
    const context = await resolveOutboundContext(req, { requireConnected: false });
    const scope = { companyId: context.companyId, sessionId: context.targetSessionName, conversationId: context.conversationId, phone: context.normalizedPhone };
    const resumed = await outboundQueueService.resumeFlowItems(scope);
    flowTrackerService.resumeFlow(context.normalizedPhone, scope);
    return res.status(200).json({ success: true, resumed });
  } catch (error) { return fail(res, error, 'Não foi possível retomar o fluxo.'); }
}

async function getActiveQuickReplyFlow(req, res) {
  try {
    const context = await resolveOutboundContext(req, { requireConnected: false });
    const scope = { companyId: context.companyId, sessionId: context.targetSessionName, conversationId: context.conversationId, phone: context.normalizedPhone };
    const queued = outboundQueueService.getActiveFlow?.(scope) || null;
    const tracked = flowTrackerService.getRunningFlow(context.normalizedPhone, scope);
    const flow = tracked
      ? (queued && (!tracked.flowRunId || tracked.flowRunId === queued.flowRunId)
        ? { ...tracked, currentStep: queued.currentStep, nextSendAt: queued.nextSendAt, stepDelaySeconds: queued.stepDelaySeconds }
        : tracked)
      : queued;
    return res.status(200).json({ flow: flow || null });
  } catch (error) { return fail(res, error, 'Não foi possível carregar o fluxo ativo.'); }
}

async function importWhatsappQuickReplies(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (!entries.length) return res.status(400).json({ success: false, error: 'Envie entries: [{ shortcut, message }].' });
    const sessionId = req.body?.sessionId ? String(req.body.sessionId).trim() : undefined;
    return res.status(200).json({ success: true, ...(await quickReplyService.importWhatsappQuickReplies(companyId, entries, { sessionId })) });
  } catch (error) { return fail(res, error, 'Não foi possível importar as respostas rápidas do WhatsApp.'); }
}

async function syncWhatsappQuickReplies(req, res) {
  const companyId = company(req, res);
  if (!companyId) return;
  try {
    const sessionId = String(req.body?.sessionId || req.query?.sessionId || 'main').trim() || 'main';
    const rawForce = req.body?.forceResync;
    const forceResync = rawForce !== undefined
      ? (rawForce === true || rawForce === 'true' || rawForce === 1 || rawForce === '1')
      : true;
    const { syncQuickRepliesFromBaileys } = require('../../../services/whatsapp/connection/stableSession');
    const baileysResult = await syncQuickRepliesFromBaileys(sessionId, companyId, { forceResync });
    if (baileysResult.success) {
      return res.status(200).json({ ...baileysResult, via: 'baileys' });
    }
    try {
      const webQuickReplyExtractor = require('../../../services/webbridge/WebQuickReplyExtractor');
      const webResult = await webQuickReplyExtractor.extractQuickReplies(sessionId, companyId, { launchIfDisconnected: false });
      if (webResult?.success) {
        return res.status(200).json({ ...webResult, via: 'webbridge' });
      }
    } catch (_) { /* ignore WebBridge fallback failure */ }
    return res.status(200).json(baileysResult);
  } catch (error) {
    return fail(res, error, 'Não foi possível sincronizar as respostas rápidas do WhatsApp.');
  }
}

module.exports = {
  importWhatsappQuickReplies,
  syncWhatsappQuickReplies,
  createQuickReply,
  deleteQuickReply,
  listQuickReplies,
  updateQuickReply,
  executeQuickReplyFlow,
  cancelQuickReplyFlow,
  pauseQuickReplyFlow,
  resumeQuickReplyFlow,
  getActiveQuickReplyFlow,
  getQuickReplyCategories,
  saveQuickReplyCategory,
};
