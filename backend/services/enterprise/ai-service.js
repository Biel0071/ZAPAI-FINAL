const fs = require('fs/promises');
const path = require('path');
const { analyzeLeadIntent } = require('../leadAnalyzer');
const { generateAIResponse } = require('../aiResponseEngine');
const { generateSalesStrategy } = require('../salesStrategyEngine');

function resolveAiMemoryFile() {
  const candidates = [
    path.join(__dirname, '..', '..', 'storage', 'data', 'ai_memory.json'),
    path.join(__dirname, '..', '..', 'src', 'infrastructure', 'data', 'ai_memory.json'),
    path.join(__dirname, '..', '..', 'data', 'ai_memory.json'),
  ];
  for (const c of candidates) {
    try {
      const fsSync = require('fs');
      if (fsSync.existsSync(c)) return c;
    } catch {}
  }
  return candidates[0];
}

const AI_MEMORY_FILE = resolveAiMemoryFile();

function classifyDecisionFromConfidence(confidence = 0) {
  const safeConfidence = Math.max(0, Math.min(1, Number(confidence || 0)));

  if (safeConfidence > 0.8) {
    return 'auto_reply';
  }

  if (safeConfidence >= 0.5) {
    return 'suggest_reply';
  }

  return 'human';
}

async function appendAiMemory(entry = {}) {
  let data = [];

  try {
    const raw = await fs.readFile(AI_MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    data = Array.isArray(parsed) ? parsed : [];
  } catch {
    data = [];
  }

  data.push({
    ...entry,
    createdAt: new Date().toISOString(),
  });

  if (data.length > 5000) {
    data = data.slice(-5000);
  }

  try {
    await fs.mkdir(path.dirname(AI_MEMORY_FILE), { recursive: true });
    await fs.writeFile(AI_MEMORY_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[AI Enterprise] Failed to write ai_memory.json:', err.message);
  }
}

async function evaluateInboundAi({ agent, chatId, conversationHistory = [], customerMessage, store, forceAutoReply = false, conversationId = null, sessionId = null, conversation = null }) {
  const recentHistory = Array.isArray(conversationHistory) ? conversationHistory.slice(-10) : [];
  const lead = analyzeLeadIntent(customerMessage, recentHistory);
  const salesStrategy = generateSalesStrategy(lead || {
    intent: conversation?.lead_intent,
    lead_temperature: conversation?.lead_temperature,
  });
  const confidence = Math.max(0, Math.min(1, Number(lead?.confidence || 0)));
  let action = classifyDecisionFromConfidence(confidence);

  if (lead?.isOutOfContext) {
    action = 'human';
    const handoffMessage = "Para garantir que você receba as informações exatas para a sua obra, vou transferir o seu atendimento para um de nossos especialistas humanos da loja. Em instantes um atendente vai continuar aqui com você! 🙏";

    await appendAiMemory({
      chatId,
      context: recentHistory,
      decision: 'human_handover_out_of_context',
      lead,
      response: handoffMessage,
    });

    return {
      action: 'human',
      transferToHuman: true,
      decision: 'human_handover_out_of_context',
      confidence: confidence || 0.15,
      lead,
      response: handoffMessage,
      agentName: agent?.name || 'Camila',
      analysis: lead,
    };
  }

  if (forceAutoReply) {
    action = 'auto_reply';
  }

  let aiReply = null;

  if (action === 'auto_reply' || action === 'suggest_reply') {
    aiReply = await generateAIResponse({
      agent,
      conversation: conversation || {
        id: conversationId || chatId,
        phone: chatId,
      },
      conversationHistory: recentHistory,
      customerMessage,
      leadAnalysis: lead,
      salesStrategy,
      store,
      sessionId,
    });
  }

  const aiTelemetry = aiReply && typeof aiReply === 'object' ? aiReply : {};
  if (aiTelemetry.action === 'error' || aiTelemetry.requiresApiKey) {
    return {
      ok: false,
      action: 'error',
      decision: 'error',
      errorCode: aiTelemetry.errorCode || 'API_PLATFORM_ERROR',
      requiresApiKey: Boolean(aiTelemetry.requiresApiKey),
      error: aiTelemetry.error || 'Motor API Platform indisponível.',
      confidence,
      lead,
      response: '',
      provider: aiTelemetry.provider || 'api_platform',
      model: aiTelemetry.model || null,
      responseTimeMs: Number(aiTelemetry.responseTimeMs) || null,
      agentName: aiTelemetry.agentName || agent?.name || null,
    };
  }

  const safeReply = String(aiTelemetry.response || aiReply || '').trim() || null;

  await appendAiMemory({
    chatId,
    context: recentHistory,
    decision: action,
    lead,
    response: safeReply,
  });

  return {
    action,
    confidence,
    decision: action,
    lead,
    response: safeReply || '',
    provider: aiTelemetry.provider,
    model: aiTelemetry.model,
    responseTimeMs: Number(aiTelemetry.responseTimeMs) || null,
    promptTokens: Number(aiTelemetry.promptTokens) || 0,
    completionTokens: Number(aiTelemetry.completionTokens) || 0,
    totalTokens: Number(aiTelemetry.totalTokens) || 0,
    agentName: aiTelemetry.agentName || agent?.name || null,
    analysis: aiTelemetry.analysis || null,
  };
}

module.exports = {
  evaluateInboundAi,
};
