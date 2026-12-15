const {
  enableAI,
  disableAI,
  getAIEnabled,
  setAIEnabled,
  getAutomationScope,
  setAutomationScope,
} = require('../../infrastructure/config/aiToggle');
const { applyPromptImprovement, updateActivePrompt, getPromptHistory, getActivePrompt } = require('../../infrastructure/config/promptManager');
const aiLearningEngine = require('../../../services/aiLearningEngine');
const { analyzeProject } = require('../../ai/core/projectAnalyzer');
const devPipeline = require('../../ai/core/devPipeline');
const { replicatePage } = require('../../ai/core/pageReplicator');
const { generatePages } = require('../../ai/core/pageLoopGenerator');
const { analyzeDoc } = require('../../ai/core/docAnalyzer');
const { answerQuestion } = require('../../ai/core/chatAssistant');
const { curateCodebase } = require('../../ai/core/codeCurator');
const { generateFeature } = require('../../ai/core/featureGenerator');
const { createModule: createModuleFromFeatureEngine } = require('../../ai/core/featureEngine');
const { runAssistantCommand } = require('../../ai/core/devAssistant');
const devCore = require('../../ai/core/devCore');
const { appendErrorLog, readErrorLogs } = require('../../ai/core/errorLogger');
const { analyzeErrorLogs } = require('../../ai/core/errorAnalyzer');
const { selfHealError } = require('../../ai/core/selfHealer');
const { buildSystemArchitectureMap } = require('../../core/common/architectureMap');
const { readRegistry } = require('../../core/common/moduleRegistry');
const { analyzeUIScreens } = require('../../ai/core/uiAnalyzer');
const { generateFeatureRoadmap } = require('../../ai/core/featureRoadmapGenerator');
const { analyzeRuntime } = require('../../ai/core/systemHealthAnalyzer');
const { generateSystemDiagnosticReport } = require('../../ai/core/systemDiagnostics');
const { SUPER_COPILOT_PROMPT } = require('../../ai/core/copilotSuperPrompt');
const {
  generateCompleteModule,
  generateCompletePages,
  runArchitectFullScan,
} = require('../../ai/core/saasArchitectEngine');
const { generateAutoReply } = require('../../infrastructure/config/ai');
const aiIntelligenceService = require('../../../services/aiIntelligenceService');
const { processAI, testAIConnection, testProviderConnection } = require('../../../services/ai.service');
const aiLogService = require('../../../services/aiLogService');
const { getCompanyId } = require('../../../services/tenantContext');

// DB query helper — used by getAgentEvolution and similar direct-query functions
async function dbQuery(sql, params) {
  try {
    const { query } = require('../../infrastructure/config/database');
    if (typeof query === 'function') {
      return query(sql, params);
    }
    const { pool } = require('../../infrastructure/config/database');
    if (pool && typeof pool.query === 'function') {
      return pool.query(sql, params);
    }
  } catch { /* ignore */ }
  return { rows: [] };
}


function getStore(req) {
  return req.app.locals.store;
}

async function enable(req, res) {
  const tenantId = getCompanyId(req);
  try {
    const enabled = await enableAI(tenantId);
    return res.status(200).json({ ai: enabled, enabled, tenantId });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to enable AI.', tenantId });
  }
}

async function disable(req, res) {
  const tenantId = getCompanyId(req);
  try {
    const enabled = await disableAI(tenantId);
    return res.status(200).json({ ai: enabled, enabled, tenantId });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to disable AI.', tenantId });
  }
}

async function toggle(req, res) {
  const enabled = req.body?.aiEnabled;
  const tenantId = req.authTenantId;
  if (!tenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const hasScope = Object.prototype.hasOwnProperty.call(req.body || {}, 'automationScope');

  if ((enabled !== undefined && typeof enabled !== 'boolean') || (enabled === undefined && !hasScope)) {
    return res.status(400).json({ error: 'Informe aiEnabled booleano e/ou automationScope válido.' });
  }

  try {
    // A pause must remain available even if the saved scope cannot be read.
    if (enabled === false) await setAIEnabled(false, tenantId);
    const automationScope = hasScope ? await setAutomationScope(req.body.automationScope, tenantId) : await getAutomationScope(tenantId).catch(() => null);
    const persisted = enabled === undefined ? await getAIEnabled(tenantId) : await setAIEnabled(enabled, tenantId);
    return res.status(200).json({ ai: persisted, enabled: persisted, tenantId, automationScope });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Não foi possível salvar o alcance da IA.', tenantId });
  }
}

async function status(req, res) {
  try {
    const aiService = require('../../../services/ai.service');
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
    const store = req.app.locals.store;
    const [enabled, integration] = await Promise.all([
      getAIEnabled(tenantId),
      aiService.getAIIntegrationStatus(store, tenantId),
    ]);
    let automationScope = null;
    let automationScopeError = null;
    try { automationScope = await getAutomationScope(tenantId); }
    catch { automationScopeError = 'Não foi possível verificar o alcance da automação. Respostas automáticas ficam bloqueadas.'; }
    const active = Boolean(enabled && integration.aiOn && automationScope && (automationScope.mode === 'all' || automationScope.phones.length > 0));

    let activeAgentName = null;
    let activeAgentRole = null;
    try {
      const aiAgentService = require('../../ai/agents/services/aiAgentService');
      const agents = await aiAgentService.listAgents(tenantId);
      const activeAgent = Array.isArray(agents) ? agents.find(a => a.active && a.key !== 'zaibot') || agents.find(a => a.active) : null;
      if (activeAgent) {
        activeAgentName = activeAgent.name;
        activeAgentRole = activeAgent.role;
      }
    } catch {
      // non-fatal fallback
    }

    return res.status(200).json({
      ...integration,
      ai: enabled,
      enabled,
      active,
      status: enabled ? 'on' : 'off',
      tenantId,
      automationScope,
      automationScopeError,
      agentName: activeAgentName,
      agentRole: activeAgentRole,
    });
  } catch (error) {
    console.error('[aiController] status failed:', error);
    return res.status(500).json({ error: error.message });
  }
}

async function getAiLogs(req, res) {
  try {
    if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
    const store = getStore(req);
    const sessionId = req.query.sessionId || req.query.session_id || null;
    const logs = await aiLogService.getLogs(store, sessionId, req.authTenantId);
    return res.status(200).json({ logs });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to fetch AI logs.' });
  }
}

function resolveVerifiedCompanyId(req, res) {
  const companyId = String(
    req?.authTenantId ||
    req?.auth?.tenantId ||
    req?.auth?.companyId ||
    req?.user?.companyId ||
    ''
  ).trim();
  if (!companyId) {
    if (res && !res.headersSent) {
      res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
    }
    return null;
  }
  return companyId;
}

async function getAiMetrics(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const store = getStore(req);
    const sessionId = req.query.sessionId || req.query.session_id || null;
    const startDate = req.query.startDate || req.query.start || null;
    const endDate = req.query.endDate || req.query.end || null;
    const datePreset = req.query.datePreset || req.query.period || ((startDate || endDate) ? 'custom' : 'today');
    const agentKey = req.query.agentKey || req.query.agent || null;

    const metrics = await aiLogService.getMetrics(store, sessionId, companyId, {
      datePreset,
      startDate,
      endDate,
      agentKey,
    });

    let providerLabel = metrics.providerLabel || null;
    if (!providerLabel) {
      try {
        const aiService = require('../../../services/ai.service');
        const integration = await aiService.getAIIntegrationStatus(store, companyId);
        if (integration?.provider) {
          providerLabel = aiLogService.formatProviderLabel(integration.provider);
        }
      } catch {
        // non-fatal
      }
    }

    let conversationsToday = 0;
    let leadsToday = 0;
    let totalConversations = 0;
    try {
      const convRes = await dbQuery(
        `SELECT
           COUNT(*) FILTER (WHERE COALESCE(last_message_at, created_at) >= CURRENT_DATE)::int AS conversations_today,
           COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::int AS leads_today,
           COUNT(*)::int AS total_conversations
         FROM conversations
         WHERE company_id = $1 AND ($2::text IS NULL OR session_id = $2)`,
        [companyId, sessionId && sessionId !== 'all' ? sessionId : null]
      );
      if (convRes?.rows?.[0]) {
        conversationsToday = Number(convRes.rows[0].conversations_today ?? 0);
        leadsToday = Number(convRes.rows[0].leads_today ?? 0);
        totalConversations = Number(convRes.rows[0].total_conversations ?? 0);
      }
    } catch {
      // keep 0 defaults if DB is unreachable
    }
    return res.status(200).json({
      conversationsToday,
      leadsToday,
      totalConversations,
      ...metrics,
      providerLabel: providerLabel || 'Provedor ZAI / API Platform',
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to fetch AI metrics.' });
  }
}

async function getZaiUsage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const zaiUsageService = require('../../../services/zaiUsageService');
    const role = req.auth?.role || 'user';
    const userId = req.auth?.sub || req.auth?.username || 'user';
    const usage = await zaiUsageService.getUsage({ companyId: req.authTenantId, userId, role });
    return res.status(200).json({ success: true, data: usage });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao consultar cota ZAI.' });
  }
}

async function rechargeZaiUsage(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const zaiUsageService = require('../../../services/zaiUsageService');
    const userId = req.auth?.sub || req.auth?.username || 'user';
    const amount = Number(req.body?.amount || 25);
    const updated = await zaiUsageService.rechargeBalance({ companyId: req.authTenantId, userId, amount });
    return res.status(200).json({ success: true, data: updated, message: `Saldo de ${amount} créditos adicionado com sucesso.` });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao recarregar saldo.' });
  }
}

async function testReply(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: "Autenticação obrigatória." });
  try {
    const role = req.auth?.role || 'user';
    const userId = req.auth?.sub || req.auth?.username || 'user';
    const providerId = String(req.body?.providerId || 'vps_engine').toLowerCase();
    const isZai = providerId === 'vps_engine' || providerId === 'zai' || providerId === 'vps';

    const zaiUsageService = require('../../../services/zaiUsageService');

    // Se for Provedor ZAI e NÃO for admin, verificar e consumir cota diária
    if (isZai && !zaiUsageService.isAdminRole(role)) {
      const quotaCheck = await zaiUsageService.consumeUsage({ companyId: req.authTenantId, userId, role });
      if (!quotaCheck.ok) {
        return res.status(402).json({
          success: false,
          quotaExceeded: true,
          error: quotaCheck.error || 'Limite diário gratuito do Provedor ZAI atingido. Adicione saldo para continuar.',
          result: {
            ok: false,
            error: quotaCheck.error,
            quotaInfo: quotaCheck.currentUsage,
          }
        });
      }
    }

    const rawSessionId = req.body?.sessionId ? String(req.body.sessionId).trim() : null;
    if (rawSessionId && !rawSessionId.startsWith('sandbox:')) {
      try {
        await require("../../../services/aiMemoryEngine").assertSession(req.authTenantId, rawSessionId);
      } catch (_) {}
    }
    const store = getStore(req);
    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    let result;
    try {
      result = await testAIConnection({
        store,
        storeId: req.body?.storeId || req.body?.agent?.storeId || null,
        companyId: req.authTenantId,
        userId,
        role,
        sessionId: rawSessionId,
        providerId: req.body?.providerId,
        model: req.body?.model,
        routingMode: req.body?.routingMode || req.body?.agent?.routingMode,
        personalityPreset: req.body?.personalityPreset || req.body?.agent?.personalityPreset,
        objective: req.body?.objective || req.body?.agent?.objective,
        tone: req.body?.tone || req.body?.agent?.tone,
        message: req.body?.message,
        prompt: req.body?.prompt,
        agentKey: req.body?.agentKey,
        agentName: req.body?.agentName,
        agent: req.body?.agent,
        temperature: req.body?.temperature,
        maxTokens: req.body?.maxTokens || req.body?.agent?.maxTokens,
        responseStyle: req.body?.responseStyle || req.body?.agent?.responseStyle,
        history: req.body?.history,
        maxWords: req.body?.maxWords || req.body?.agent?.maxWords,
        timeoutMs: Number(req.body?.timeoutMs) || 90000,
        targetMaxLatencyMs: Number(req.body?.targetMaxLatencyMs) || 0,
        clientSessionId: req.body?.clientSessionId || null,
        abortSignal: abortController.signal,
      });
    } finally {
      res.off('close', onClientClose);
    }

    if (res.writableEnded || result?.aborted) {
      return undefined;
    }

    const quotaInfo = isZai ? await zaiUsageService.getUsage({ companyId: req.authTenantId, userId, role }) : null;

    return res.status(200).json({
      success: Boolean(result.ok),
      result: {
        ...result,
        quotaInfo,
      },
      error: result.ok ? null : result.error || 'AI test failed.',
      errorCode: result.errorCode || null,
      requiresApiKey: Boolean(result.requiresApiKey),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'AI test failed.' });
  }
}

async function compareBehaviorReplies(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const role = req.auth?.role || 'user';
    const userId = req.auth?.sub || req.auth?.username || 'user';
    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ success: false, error: 'Pergunta de teste é obrigatória.' });
    }
    const store = getStore(req);
    const { compareAgentBehaviors } = require('../../../services/ai.service');
    const results = await compareAgentBehaviors({
      store,
      companyId: req.authTenantId,
      userId,
      role,
      sessionId: req.body?.sessionId || null,
      agentKey: req.body?.agentKey || null,
      message,
      history: Array.isArray(req.body?.history) ? req.body.history : [],
      variants: Array.isArray(req.body?.variants) ? req.body.variants : [],
    });
    return res.status(200).json({ success: true, message, variants: results });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao comparar personalidades.' });
  }
}

async function refinePrompt(req, res) {
  try {
    const store = getStore(req);
    const { currentPrompt, instruction } = req.body;
    
    if (!instruction) {
      return res.status(400).json({ success: false, error: 'Instruções de refinamento vazias.' });
    }

    const { refineAgentPrompt } = require('../../../services/ai.service');
    const refined = await refineAgentPrompt({
      store,
      currentPrompt,
      instruction,
      companyId: req.authTenantId,
    });

    return res.status(200).json({
      success: true,
      refinedPrompt: refined,
    });
  } catch (error) {
    console.error('[AI CONTROLLER] refinePrompt failed:', error.message);
    return res.status(500).json({ success: false, error: error.message || 'Erro ao refinar prompt.' });
  }
}

async function testProviders(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const results = await Promise.all(['openai', 'gemini', 'claude', 'groq'].map(providerId => testAIConnection({
      store: getStore(req), companyId: req.authTenantId, providerId,
      message: 'Responda apenas OK.', prompt: 'Teste técnico de conectividade.',
    })));
    return res.status(200).json({ success: true, results });
  } catch {
    return res.status(503).json({ success: false, error: 'Não foi possível verificar os provedores da empresa.' });
  }
}

async function getProviderModels(req, res) {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const aiModelRouter = require('../../../services/aiModelRouter');
    const providerId = String(req.params?.providerId || 'vps_engine').trim();
    const agentKey = String(req.query?.agentKey || '').trim();
    const role = String(req.auth?.role || 'user').toLowerCase();
    const catalog = await aiModelRouter.getProviderCatalog({
      companyId: req.authTenantId,
      agentKey,
      role,
    });
    const zaiEntry = Array.isArray(catalog?.providers)
      ? catalog.providers.find((p) => p.id === 'zai' || p.id === 'api_platform' || p.id === providerId) || catalog.providers[0]
      : null;
    const rawModels = Array.isArray(zaiEntry?.models)
      ? zaiEntry.models.map((m) => (typeof m === 'string' ? m : m.id)).filter(Boolean)
      : ['auto'];
    const models = rawModels.includes('auto') ? rawModels : ['auto', ...rawModels];
    return res.status(200).json({
      success: true,
      providerId,
      activeModel: catalog?.routingPolicy?.defaultModel || 'auto',
      connected: Boolean(zaiEntry?.hasCredential),
      models,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Falha ao consultar modelos do provedor.' });
  }
}


async function learningDashboard(req, res) {
  return res.status(200).json(aiLearningEngine.buildDashboard(getStore(req)));
}

async function runLearningAnalysis(req, res) {
  const result = await aiLearningEngine.analyzeAndStore(getStore(req));
  return res.status(200).json(result);
}

async function applyLearningSuggestion(req, res) {
  const { id } = req.params;
  const store = getStore(req);
  const suggestion = (store.aiLearningLogs || []).find((log) => log.id === id);

  if (!suggestion) {
    return res.status(404).json({ error: 'Suggestion not found.' });
  }

  const promptVersion = await applyPromptImprovement(
    store,
    suggestion.suggestedImprovement.suggestedPromptImprovement,
    `Applied suggestion ${id}`
  );

  suggestion.status = 'applied';
  suggestion.appliedAt = new Date().toISOString();

  if (typeof store.saveAiState === 'function') {
    await store.saveAiState();
  }

  return res.status(200).json({
    promptVersion,
    suggestion,
  });
}

async function editLearningSuggestion(req, res) {
  const { id } = req.params;
  const { suggestedNewFlow, suggestedPromptImprovement, suggestedResponse } = req.body || {};
  const store = getStore(req);
  const suggestion = (store.aiLearningLogs || []).find((log) => log.id === id);

  if (!suggestion) {
    return res.status(404).json({ error: 'Suggestion not found.' });
  }

  suggestion.suggestedImprovement = {
    ...suggestion.suggestedImprovement,
    ...(suggestedNewFlow ? { suggestedNewFlow } : {}),
    ...(suggestedPromptImprovement ? { suggestedPromptImprovement } : {}),
    ...(suggestedResponse ? { suggestedResponse } : {}),
  };
  suggestion.status = 'edited';

  if (typeof store.saveAiState === 'function') {
    await store.saveAiState();
  }

  return res.status(200).json(suggestion);
}

async function ignoreLearningSuggestion(req, res) {
  const { id } = req.params;
  const store = getStore(req);
  const suggestion = (store.aiLearningLogs || []).find((log) => log.id === id);

  if (!suggestion) {
    return res.status(404).json({ error: 'Suggestion not found.' });
  }

  suggestion.status = 'ignored';

  if (typeof store.saveAiState === 'function') {
    await store.saveAiState();
  }

  return res.status(200).json(suggestion);
}

function getPrompt(req, res) {
  const store = getStore(req);
  const prompt = getActivePrompt(store);
  const versions = getPromptHistory(store);
  return res.status(200).json({ prompt, versions });
}

async function savePrompt(req, res) {
  const { prompt } = req.body || {};

  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'The field prompt is required.' });
  }

  const store = getStore(req);

  try {
    const version = await updateActivePrompt(store, prompt.trim(), 'Manual save');
    return res.status(200).json({ success: true, version });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to save prompt.' });
  }
}

async function reply(req, res) {
  try {
    const store = getStore(req);
    const phone = String(req.body?.phone || '').trim();
    const text = String(req.body?.text || req.body?.message || '').trim();
    const name = String(req.body?.name || '').trim() || phone || 'Contato';
    const contextualHistory = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!text) {
      return res.status(400).json({ error: 'The field text is required.' });
    }

    const openAiContext =
      aiIntelligenceService.getOpenAIContextForContact(store, phone) || {
        contactId: phone,
        history: contextualHistory,
        intent: 'information',
        name,
        phone,
        prefersAudio: false,
        sentiment: 'neutral',
        summary: '',
        tags: [],
      };

    const openAiReply = await generateAutoReply(store, {
      context: openAiContext,
      name,
      phone,
      text,
    }).catch(() => null);

    if (openAiReply) {
      return res.status(200).json({
        provider: 'openai',
        reply: openAiReply,
      });
    }

    const aiEngineResponse = await processAI({
      contact: { name, phone },
      history: contextualHistory,
      message: text,
      store,
    });

    if (aiEngineResponse?.reply) {
      return res.status(200).json({
        intent: aiEngineResponse.intent,
        leadScore: aiEngineResponse.leadScore,
        provider: 'ai-engine',
        reply: aiEngineResponse.reply,
        suggestion: aiEngineResponse.suggestion || null,
      });
    }

    return res.status(503).json({
      error: 'No AI provider is currently available.',
      provider: 'fallback',
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'AI reply failed.' });
  }
}

function promptHistory(req, res) {
  return res.status(200).json(getPromptHistory(getStore(req)));
}

async function projectAnalyze(req, res) {
  try {
    const autoCreateMissingPages = req.query?.autoCreateMissingPages !== 'false';
    const analysis = await analyzeProject({ autoCreateMissingPages });
    return res.status(200).json(analysis);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Project analysis failed.' });
  }
}

async function architectureMap(req, res) {
  try {
    const map = await buildSystemArchitectureMap();
    return res.status(200).json(map);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to build architecture map.' });
  }
}

async function uiAnalyze(req, res) {
  try {
    const pageName = String(req.query?.pageName || '').trim();
    const result = await analyzeUIScreens({ pageName });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'UI analysis failed.' });
  }
}

async function featureRoadmap(req, res) {
  try {
    const roadmap = await generateFeatureRoadmap();
    return res.status(200).json(roadmap);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Feature roadmap generation failed.' });
  }
}

async function architectFullScan(req, res) {
  try {
    const autoCreateMissingPages = req.query?.autoCreateMissingPages === 'true';
    const pageName = String(req.query?.pageName || '').trim();

    const report = await runArchitectFullScan({
      autoCreateMissingPages,
      pageName,
    });

    return res.status(200).json(report);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Architect full scan failed.' });
  }
}

function copilotSuperPrompt(req, res) {
  return res.status(200).json({
    prompt: SUPER_COPILOT_PROMPT,
    suggestedUsage: {
      role: 'AI Software Architect and Senior Fullstack Engineer',
      flow: [
        'Analyze full project',
        'Build project map',
        'Detect issues',
        'Generate roadmap',
        'Generate complete feature modules',
        'Run smoke/API/UI validations',
      ],
    },
  });
}

async function generateFullstackModule(req, res) {
  try {
    const moduleName = String(req.body?.moduleName || req.body?.module || '').trim();

    if (!moduleName) {
      return res.status(400).json({ error: 'moduleName is required.' });
    }

    const runTests = req.body?.runTests !== false;
    const result = await generateCompleteModule({
      moduleName,
      app: req.app,
      runTests,
    });

    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Fullstack module generation failed.' });
  }
}

async function generateFullPages(req, res) {
  try {
    const pageNames = Array.isArray(req.body?.pageNames) ? req.body.pageNames : [];
    const templatePage = String(req.body?.templatePage || 'Inbox').trim() || 'Inbox';
    const runTests = req.body?.runTests === true;

    if (pageNames.length === 0) {
      return res.status(400).json({ error: 'pageNames must be a non-empty array.' });
    }

    const result = await generateCompletePages({
      app: req.app,
      pageNames,
      runTests,
      templatePage,
    });

    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Full page generation failed.' });
  }
}

async function systemHealth(req, res) {
  try {
    const autoRecover = req.query?.autoRecover !== 'false';
    const result = await analyzeRuntime({ app: req.app, autoRecover });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'System health analysis failed.' });
  }
}

async function systemDiagnostics(req, res) {
  try {
    const autoRecover = req.query?.autoRecover !== 'false';
    const report = await generateSystemDiagnosticReport({ app: req.app, autoRecover });
    return res.status(200).json(report);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'System diagnostics failed.' });
  }
}

async function systemStatus(req, res) {
  try {
    const autoRecover = req.query?.autoRecover !== 'false';
    const runtime = await analyzeRuntime({ app: req.app, autoRecover });
    const backendStatus = runtime.backendStatus || 'offline';
    const frontendStatus = runtime.frontendStatus || 'offline';
    const whatsappConnection = runtime.whatsappStatus || 'disconnected';
    const aiModules = runtime.aiModulesStatus || 'unknown';
    const warnings = runtime.warnings || [];
    const errors = runtime.errors || [];

    return res.status(200).json({
      system: backendStatus === 'online' && frontendStatus === 'online' ? 'online' : 'degraded',
      frontend: frontendStatus,
      backend: backendStatus,
      whatsapp: whatsappConnection,
      aiModules,
      warnings,
      errors,
      lastErrors: errors,
      backendStatus,
      frontendStatus,
      whatsappConnection,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'System status failed.' });
  }
}

async function systemRegistry(req, res) {
  try {
    const registry = await readRegistry();
    return res.status(200).json(registry);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load system registry.' });
  }
}

async function projectStatus(req, res) {
  try {
    const autoCreateRun = await analyzeProject({ autoCreateMissingPages: true });
    const latest = await analyzeProject({ autoCreateMissingPages: false });
    const { pipeline } = await devPipeline.refreshPipeline({ autoCreateMissingPages: false });

    return res.status(200).json({
      pagesCreated: (autoCreateRun.autoCreatedPages || []).length,
      pagesMissing: latest.missingPages,
      apisMissing: latest.missingApis,
      unusedFiles: latest.unusedFiles || [],
      pipelineTasks: pipeline,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to build project status.' });
  }
}

async function pipelineRefresh(req, res) {
  try {
    const autoCreateMissingPages = req.query?.autoCreateMissingPages === 'true';
    const result = await devPipeline.refreshPipeline({ autoCreateMissingPages });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to refresh pipeline.' });
  }
}

function pipelineList(req, res) {
  return res.status(200).json({ pipeline: devPipeline.listPipeline() });
}

async function replicateProjectPage(req, res) {
  try {
    const { templatePage, newPageName } = req.body || {};
    if (!templatePage || !newPageName) {
      return res.status(400).json({ error: 'templatePage and newPageName are required.' });
    }

    const result = await replicatePage(templatePage, newPageName);
    await devPipeline.refreshPipeline({ autoCreateMissingPages: false });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to replicate page.' });
  }
}

async function generateProjectPages(req, res) {
  try {
    const { pageNames, templatePage } = req.body || {};
    if (!Array.isArray(pageNames) || pageNames.length === 0) {
      return res.status(400).json({ error: 'pageNames must be a non-empty array.' });
    }

    const results = await generatePages(pageNames, { templatePage: templatePage || 'Inbox' });
    await devPipeline.refreshPipeline({ autoCreateMissingPages: false });
    return res.status(200).json({ results });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to generate pages.' });
  }
}

async function analyzeProjectDoc(req, res) {
  try {
    const { filePath } = req.body || {};
    if (!filePath) {
      return res.status(400).json({ error: 'filePath is required.' });
    }

    const result = await analyzeDoc(filePath);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to analyze DOCX.' });
  }
}

async function assistantChat(req, res) {
  try {
    const { question } = req.body || {};
    if (!question || typeof question !== 'string') {
      return res.status(400).json({ error: 'question is required.' });
    }

    const result = await answerQuestion(question);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Assistant failed to answer.' });
  }
}

async function codeCuration(req, res) {
  try {
    const result = await curateCodebase({ autoCreateMissingPages: false });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Code curation failed.' });
  }
}

async function runAITests(req, res) {
  try {
    const { runAllTests } = require('../../../tests/testRunner');
    const report = await runAllTests({
      app: req.app,
      autoFix: req.body?.autoFix !== false,
    });

    return res.status(200).json(report);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to execute AI test runner.' });
  }
}

async function logFrontendError(req, res) {
  try {
    const { error, page, stack, timestamp } = req.body || {};

    if (!error) {
      return res.status(400).json({ error: 'error field is required.' });
    }

    const entry = await appendErrorLog({
      error,
      page,
      stack,
      timestamp,
    });

    const selfHealing = await selfHealError(entry, { app: req.app });

    return res.status(200).json({
      success: true,
      logged: entry,
      analysis: selfHealing.analysis,
      fixesApplied: selfHealing.fixesApplied,
      testReport: selfHealing.testReport,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to log frontend error.' });
  }
}

async function getFrontendErrorLogs(req, res) {
  try {
    const limit = Number(req.query?.limit) || 30;
    const errors = await readErrorLogs(limit);
    const analysis = analyzeErrorLogs(errors);

    return res.status(200).json({
      errors,
      analysis,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to read frontend error logs.' });
  }
}

async function createFeature(req, res) {
  try {
    const feature = String(req.body?.feature || '').trim();

    if (!feature) {
      return res.status(400).json({ error: 'feature is required.' });
    }

    const result = await generateFeature(feature);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to generate feature.' });
  }
}

async function createModule(req, res) {
  try {
    const moduleName = String(req.body?.moduleName || req.body?.module || '').trim();

    if (!moduleName) {
      return res.status(400).json({ error: 'moduleName is required.' });
    }

    const result = await createModuleFromFeatureEngine(moduleName);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to generate module.' });
  }
}

async function runDevCoreTask(req, res) {
  try {
    const task = String(req.body?.task || '').trim();
    const payload = req.body?.payload || {};

    if (!task) {
      return res.status(400).json({ error: 'task is required.' });
    }

    const result = await devCore.runTask(task, payload);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Dev Core task failed.' });
  }
}

async function fixSystemIssues(req, res) {
  try {
    const fixedImports = await devCore.fixBrokenImports();
    const analysis = await devCore.analyzeProjectCore();

    return res.status(200).json({
      fixedImports,
      analysis,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to fix system issues.' });
  }
}

async function assistantCommand(req, res) {
  try {
    const command = String(req.body?.command || '').trim();
    if (!command) {
      return res.status(400).json({ error: 'command is required.' });
    }

    const result = await runAssistantCommand(command, {
      source: 'api',
      userId: req.body?.userId,
    });
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Assistant command failed.' });
  }
}

async function testVoice(req, res) {
  try {
    const { text, voiceId, companyId } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text is required for voice testing.' });
    }
    if (!voiceId) {
      return res.status(400).json({ error: 'Voice ID is required.' });
    }

    const audioGenerationService = require('../../../services/audioGenerationService');
    const resolvedCompanyId = companyId || req.authTenantId || 'default';

    const result = await audioGenerationService.generateVoice({
      text,
      companyId: resolvedCompanyId,
      customVoiceSettings: {
        voiceId,
      },
    });

    res.json({
      success: true,
      url: result.url,
    });
  } catch (err) {
    if (err?.code === 'API_PLATFORM_KEY_REQUIRED' || err?.requiresApiKey) {
      return res.status(400).json({
        success: false,
        errorCode: 'API_PLATFORM_KEY_REQUIRED',
        requiresApiKey: true,
        error: err.message,
      });
    }
    console.error('[VOICE_TEST_ERROR]', err);
    res.status(500).json({ error: err.message });
  }
}

async function transcribe(req, res) {
  try {
    const companyId = String(
      req.authTenantId ||
      req.headers['x-company-id'] ||
      req.headers['x-tenant-id'] ||
      req.auth?.tenantId ||
      req.body?.companyId ||
      'default'
    ).trim() || 'default';
    const rawMessageId = req.body?.messageId ?? req.body?.message_id ?? null;
    const numericMessageId = rawMessageId !== null && rawMessageId !== '' && Number.isFinite(Number(rawMessageId))
      ? Number(rawMessageId)
      : null;

    const messageRepository = require('../../data/repositories/messageRepository');
    let dbMessage = null;
    if (numericMessageId !== null) {
      dbMessage = await messageRepository.findById(numericMessageId, companyId).catch(() => null);
      if (dbMessage?.transcription && req.body?.force !== true) {
        return res.json({
          text: dbMessage.transcription,
          messageId: dbMessage.id,
          saved: true,
          cached: true,
          provider: 'api_platform',
        });
      }
    }

    const pickNonBlob = (val) => {
      const s = typeof val === 'string' ? val.trim() : '';
      return s && !s.startsWith('blob:') ? s : '';
    };
    const isGenericAudioPlaceholder = (val) => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === 'áudio' || s === 'audio' || s === '[audio]';
    };

    const bodyMediaCandidate =
      pickNonBlob(req.body?.mediaUrl) ||
      pickNonBlob(req.body?.media_url) ||
      pickNonBlob(req.body?.url) ||
      pickNonBlob(req.body?.audioUrl) ||
      pickNonBlob(req.body?.path);

    const dbMediaCandidate =
      pickNonBlob(dbMessage?.mediaPath) ||
      pickNonBlob(dbMessage?.mediaUrl);

    const rawFileNameCandidate = [
      req.body?.fileName,
      req.body?.filename,
      dbMessage?.fileName,
      dbMessage?.metadata?.fileName,
    ].find((c) => c && !isGenericAudioPlaceholder(c)) || '';

    let resolvedMediaSource = bodyMediaCandidate || dbMediaCandidate || rawFileNameCandidate;

    if (!resolvedMediaSource && dbMessage) {
      try {
        const db = require('../../infrastructure/config/database');
        const histRes = await db.query(
          `SELECT media_path
           FROM whatsapp_history_items
           WHERE (company_id = $1 OR ($1 IN ('default', '1') AND company_id IN ('default', '1')))
             AND ((external_message_id IS NOT NULL AND external_message_id = $2) OR id::text = $3)
             AND media_path IS NOT NULL
             AND length(media_path) > 0
           LIMIT 1`,
          [companyId, String(dbMessage.whatsappMessageId || ''), String(rawMessageId || '')]
        );
        if (histRes.rows?.[0]?.media_path) {
          resolvedMediaSource = String(histRes.rows[0].media_path).trim();
        }
      } catch (_) {}
    }

    if (!resolvedMediaSource) {
      const blobFallback =
        String(req.body?.mediaUrl || req.body?.url || '').trim();
      if (blobFallback && !blobFallback.startsWith('blob:')) {
        resolvedMediaSource = blobFallback;
      }
    }

    if (!resolvedMediaSource) {
      if (dbMessage && (dbMessage.type === 'audio' || dbMessage.mediaType === 'audio')) {
        return res.status(422).json({
          error: 'Áudio não disponível no servidor (mídia não entregue pelo WhatsApp).',
        });
      }
      return res.status(400).json({ error: 'URL do áudio não informada.' });
    }

    const { transcribeAudio } = require('../../../services/ai.service');
    const text = await transcribeAudio({ mediaUrl: resolvedMediaSource, companyId });

    let savedMessage = null;
    if (numericMessageId !== null && text && String(text).trim()) {
      try {
        savedMessage = await messageRepository.updateMessageAnalysis(
          numericMessageId,
          {
            transcription: String(text).trim(),
            transcribedAt: new Date().toISOString(),
            engine: 'api_platform',
          },
          companyId
        );
        const io = req.app?.locals?.store?.io || global.io;
        if (io && savedMessage) {
          io.emit('message:updated', savedMessage);
        }
      } catch (persistErr) {
        console.warn('[Transcription Controller] Non-fatal persistence error:', persistErr?.message || persistErr);
      }
    }

    return res.json({
      text,
      messageId: savedMessage?.id || rawMessageId || null,
      saved: Boolean(savedMessage),
      provider: 'api_platform',
    });
  } catch (error) {
    console.error('[Transcription Controller] Error:', error.message);
    if (error?.code === 'API_PLATFORM_KEY_REQUIRED' || error?.requiresApiKey) {
      return res.status(503).json({
        error: error.message,
        errorCode: 'API_PLATFORM_KEY_REQUIRED',
        requiresApiKey: true,
      });
    }
    return res.status(500).json({ error: error.message || 'Erro durante a transcrição do áudio.' });
  }
}

async function evolveAgent(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { agentKey, instruction, apply = false, changes = null, sourceDescription = null } = req.body;
    const store = req.app.locals.store;
    
    const agentEvolutionService = require('../../../services/agentEvolutionService');
    
    if (apply && changes) {
      const updated = await agentEvolutionService.applyAgentChanges(
        agentKey,
        changes,
        sourceDescription || 'Ajuste via Prompt',
        'prompt_refinement',
        companyId
      );
      return res.json({ success: true, agent: updated });
    }
    
    if (!instruction) {
      return res.status(400).json({ error: 'Instrução do prompt é obrigatória.' });
    }
    
    const preview = await agentEvolutionService.refineWholeAgent(
      agentKey,
      instruction,
      store,
      companyId
    );
    
    return res.json({ success: true, preview });
  } catch (err) {
    console.error('[evolveAgent_error]', err);
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function getAgentLearning(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { key } = req.params;
    const agentLearningRepo = require('../../data/repositories/agentLearningRepository');
    
    const pending = await agentLearningRepo.getPendingEvents(key, companyId, 50);
    const stats = await agentLearningRepo.getEventStats(key, companyId);
    
    res.json({ success: true, pending, stats });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function answerLearningEvent(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { id } = req.params;
    const { answer } = req.body || {};
    if (!answer || !String(answer).trim()) {
      return res.status(400).json({ error: 'A resposta é obrigatória.' });
    }
    const agentLearningRepo = require('../../data/repositories/agentLearningRepository');
    const updated = await agentLearningRepo.answerEvent(id, String(answer).trim(), companyId);
    if (!updated) {
      return res.status(404).json({ error: 'Evento de aprendizado não encontrado nesta empresa.' });
    }
    res.json({ success: true, event: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function applyLearningAnswer(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { id } = req.params;
    const store = req.app.locals.store;
    
    const agentEvolutionService = require('../../../services/agentEvolutionService');
    const result = await agentEvolutionService.learnFromAnswer(
      id,
      req.body?.answer || '',
      store,
      companyId,
      req.body?.targetField || null
    );
    
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[applyLearningAnswer_error]', err);
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function ignoreLearningEvent(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { id } = req.params;
    const agentLearningRepo = require('../../data/repositories/agentLearningRepository');
    const updated = await agentLearningRepo.ignoreEvent(id, companyId);
    if (!updated) {
      return res.status(404).json({ error: 'Evento de aprendizado não encontrado nesta empresa.' });
    }
    res.json({ success: true, event: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function getAgentEvolution(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { key } = req.params;
    const agentLearningRepo = require('../../data/repositories/agentLearningRepository');
    const agentMemoryGraphService = require('../../../services/agentMemoryGraphService');
    setImmediate(() => {
      agentMemoryGraphService.bootstrapAgentMemoryGraph({ agentKey: key, agentName: key, companyId }).catch(() => {});
    });

    const humanAttendanceLearner = require('../../ai/evolutionary/humanAttendanceLearner');

    const [history, stats, appliedEvents, graphSnapshot, qualifiedRes, humanLearnerStats] = await Promise.all([
      agentLearningRepo.getEvolutionHistory(key, companyId, 30),
      agentLearningRepo.getEventStats(key, companyId),
      agentLearningRepo.getRecentAppliedEvents(key, companyId, 12),
      agentMemoryGraphService.getGraphSnapshot(key, companyId).catch(() => ({
        nodes: [],
        edges: [],
        stats: { episodes: 0, concepts: 0, contacts: 0 },
      })),
      dbQuery(`SELECT COUNT(*)::int AS count FROM conversations conv WHERE conv.company_id = $1`, [companyId]).catch(() => ({ rows: [{ count: 0 }] })),
      humanAttendanceLearner.calculateAgentLevel({ companyId, agentKey: key }).catch(() => null),
    ]);

    const fieldCounts = new Map();
    for (const log of history) {
      let fields = log.fields_changed || {};
      if (typeof fields === 'string') {
        try { fields = JSON.parse(fields); } catch { fields = {}; }
      }
      for (const field of Object.keys(fields || {})) {
        fieldCounts.set(field, (fieldCounts.get(field) || 0) + 1);
      }
    }
    for (const event of appliedEvents) {
      const field = event.applied_to_field || 'memory';
      fieldCounts.set(field, (fieldCounts.get(field) || 0) + 1);
    }

    const appliedCount = Number(stats.applied || 0);
    const pendingCount = Number(stats.pending || 0);
    const learnedConcepts = Number(graphSnapshot.stats?.concepts || 0);
    const dbQualifiedCount = Number(qualifiedRes?.rows[0]?.count || 0);
    const episodeCount = Number(graphSnapshot.stats?.episodes || 0);

    const humanVolumeQualified = Math.round((humanLearnerStats?.totalHumanMessages || 0) / 25);
    const qualifiedConversations = Math.max(dbQualifiedCount, episodeCount, humanVolumeQualified);

    // Exact Level Tier Rules (Nível 1 a 10) with resetting level goals & doubled progression
    const LEVEL_TIERS = [
      { level: 1, title: 'Iniciante', min: 0, cumTarget: 10, targetNew: 10 },
      { level: 2, title: 'Intermediário', min: 10, cumTarget: 40, targetNew: 30 },
      { level: 3, title: 'Avançado', min: 40, cumTarget: 140, targetNew: 100 },
      { level: 4, title: 'Especialista', min: 140, cumTarget: 340, targetNew: 200 },
      { level: 5, title: 'Mestre IA', min: 340, cumTarget: 740, targetNew: 400 },
      { level: 6, title: 'Guardião IA', min: 740, cumTarget: 1540, targetNew: 800 },
      { level: 7, title: 'Estrategista IA', min: 1540, cumTarget: 3140, targetNew: 1600 },
      { level: 8, title: 'Arquiteto IA', min: 3140, cumTarget: 6340, targetNew: 3200 },
      { level: 9, title: 'Oráculo IA', min: 6340, cumTarget: 12740, targetNew: 6400 },
      { level: 10, title: 'Sábio Supremo', min: 12740, cumTarget: 25540, targetNew: 12800 },
    ];

    let matchedTier = LEVEL_TIERS[0];
    for (const tier of LEVEL_TIERS) {
      if (qualifiedConversations >= tier.min) {
        matchedTier = tier;
      }
    }

    const currentInLevel = Math.max(0, qualifiedConversations - matchedTier.min);
    const targetInLevel = matchedTier.targetNew;
    const percentageInLevel = Math.min(100, Math.round((currentInLevel / Math.max(1, targetInLevel)) * 100));

    const level = `Nível ${matchedTier.level} (${matchedTier.title})`;
    const currentGoalProgress = currentInLevel;
    const targetGoal = targetInLevel;

    const answerPoints = Math.round(Math.min(qualifiedConversations / 100, 1) * 40);
    const refinementPoints = Math.round(Math.min((history.length + appliedCount) / 20, 1) * 30);
    const coveragePoints = Math.round(Math.min((fieldCounts.size + learnedConcepts) / 20, 1) * 20);
    const hasLearningActivity = qualifiedConversations > 0 || appliedCount > 0 || history.length > 0;
    const queuePoints = hasLearningActivity ? (pendingCount === 0 ? 10 : Math.max(0, 10 - pendingCount)) : 0;
    const score = Math.min(100, Math.max(5, answerPoints + refinementPoints + coveragePoints + queuePoints));

    const rootId = `agent:${key}`;
    const nodes = [{ id: rootId, type: 'agent', label: key, weight: Math.max(1, history.length) }];
    const edges = [];
    const fieldNames = [...fieldCounts.keys()].slice(0, 8);
    for (const field of fieldNames) {
      const fieldId = `field:${field}`;
      nodes.push({ id: fieldId, type: 'field', label: field, weight: fieldCounts.get(field) });
      edges.push({ source: rootId, target: fieldId, relation: 'aprendeu' });
    }
    for (const event of appliedEvents.slice(0, 8)) {
      const field = event.applied_to_field || 'memory';
      const fieldId = `field:${field}`;
      if (!nodes.some((node) => node.id === fieldId)) {
        nodes.push({ id: fieldId, type: 'field', label: field, weight: 1 });
        edges.push({ source: rootId, target: fieldId, relation: 'aprendeu' });
      }
      const lessonId = `lesson:${event.id}`;
      const lessonLabel = String(event.customer_question || 'Resposta ensinada').slice(0, 72);
      nodes.push({ id: lessonId, type: 'lesson', label: lessonLabel, weight: 1 });
      edges.push({ source: fieldId, target: lessonId, relation: 'responde' });
    }

    if (graphSnapshot.nodes.length > 0) {
      for (const snapshotNode of graphSnapshot.nodes) {
        if (!nodes.some((n) => n.id === snapshotNode.id)) {
          nodes.push(snapshotNode);
        }
      }
      for (const snapshotEdge of graphSnapshot.edges) {
        if (!edges.some((e) => e.source === snapshotEdge.source && e.target === snapshotEdge.target && e.relation === snapshotEdge.relation)) {
          edges.push(snapshotEdge);
        }
      }
      for (const node of graphSnapshot.nodes.filter((item) => ['contact', 'concept', 'topic', 'product', 'objection', 'preference', 'habit', 'insight'].includes(item.type)).slice(0, 24)) {
        if (!edges.some((e) => e.source === rootId && e.target === node.id)) {
          const relation = node.type === 'contact' ? 'atendeu' : (node.type === 'insight' ? 'registrou_insight' : 'aprendeu');
          edges.push({ source: rootId, target: node.id, relation });
        }
      }
    }

    let agentProfile = null;
    try {
      const convEvoService = require('../../../services/conversationEvolutionService');
      agentProfile = await convEvoService.getAgentEvolutionProfile(key, companyId);
    } catch (_) {}

    res.json({
      success: true,
      history,
      stats: { ...stats, qualifiedConversations },
      evolution: {
        score,
        level,
        goal: {
          current: currentGoalProgress,
          target: targetGoal,
          percentage: percentageInLevel,
        },
        components: { answers: answerPoints, refinements: refinementPoints, coverage: coveragePoints, queue: queuePoints },
      },
      memoryGraph: { nodes, edges },
      humanStats: humanLearnerStats,
      agentProfile,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function detectAgentGaps(req, res) {
  try {
    const companyId = resolveVerifiedCompanyId(req, res);
    if (!companyId) return;
    const { key } = req.params;
    const agentEvolutionService = require('../../../services/agentEvolutionService');
    
    const createdCount = await agentEvolutionService.detectUnansweredQuestions(key, companyId);
    res.json({ success: true, createdCount });
  } catch (err) {
    console.error('[detectAgentGaps_error]', err);
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function analyzeUploadedMedia(req, res) {
  try {
    const { fileName, fileType, agentName, companyDesc } = req.body;
    const store = req.app.locals.store;
    const { processAI } = require('../../../services/ai.service');

    const promptText = `Você é um analista técnico de mídias e documentos comerciais. Analise o arquivo "${fileName || 'documento'}" (${fileType || 'arquivo'}) da empresa "${companyDesc || 'Loja'}".
Gerar duas descrições estruturadas em formato JSON:
1. "descricao_ia": Instrução técnica detalhada e regras claras para que um atendente robô de IA saiba exatamente QUANDO e POR QUE enviar este arquivo aos clientes no WhatsApp (ex: quando o cliente pedir tabela de preços, catálogo ou documento oficial).
2. "descricao_humana": Resumo amigável, direto e legível para um operador humano entender o conteúdo do arquivo.

Responda ESTRITAMENTE em formato JSON exato no formato:
{
  "descricao_ia": "...",
  "descricao_humana": "..."
}`;

    const aiRes = await processAI({
      contact: { name: 'Sistema', phone: '00000' },
      history: [],
      message: promptText,
      store,
      agentName: agentName || 'Atendente',
    });

    let resultJson = {
      descricao_ia: `Envie esta mídia (${fileName}) quando o cliente solicitar documentação oficial ou informações sobre ${fileName}.`,
      descricao_humana: `Arquivo ${fileName} cadastrado para envio automático pela IA.`,
    };

    if (aiRes && aiRes.reply) {
      try {
        const clean = aiRes.reply.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(clean);
        if (parsed.descricao_ia) resultJson.descricao_ia = parsed.descricao_ia;
        if (parsed.descricao_humana) resultJson.descricao_humana = parsed.descricao_humana;
      } catch (err) {
        console.warn('[ANALYZE_MEDIA_JSON_PARSE_FALLBACK]', err.message);
      }
    }

    return res.json({ success: true, ...resultJson });
  } catch (error) {
    console.error('[ANALYZE_MEDIA_ERROR]', error);
    return res.status(500).json({ error: error.message });
  }
}

async function generateFollowUpPrompt(req, res) {
  try {
    const { agentName, sector, objective, company, products } = req.body;
    const store = req.app.locals.store;
    const { processAI } = require('../../../services/ai.service');

    const promptText = `Crie um prompt completo de geração de mensagens de follow-up altamente otimizado para vendas e conversão no WhatsApp.
Dados do atendente:
- Nome: ${agentName || 'Atendente'}
- Setor: ${sector || 'Comercial'}
- Objetivo: ${objective || 'Vender e retomar contatos'}
- Empresa: ${company || 'Loja'}
- Produtos/Serviços: ${products || 'Geral'}

O prompt deve instruir a IA a analisar o histórico da conversa e criar 3 mensagens sequenciais de follow-up amigáveis, sem serem invasivas, com ofertas ou perguntas relevantes para reaquecer o cliente.
Retorne APENAS o texto do prompt formatado e pronto para uso no sistema.`;

    const aiRes = await processAI({
      contact: { name: 'Sistema', phone: '00000' },
      history: [],
      message: promptText,
      store,
      agentName: agentName || 'Atendente',
    });

    const generatedPrompt = aiRes?.reply || `Você é um assistente especializado em criar mensagens de follow-up personalizadas para conversas de WhatsApp, com foco em conversão de vendas para ${company || 'a empresa'}.\n\nSua função é analisar a conversa fornecida e gerar 3 mensagens de follow-up sequenciais, amigáveis e estratégicas.`;

    return res.json({ success: true, prompt: generatedPrompt });
  } catch (error) {
    console.error('[GENERATE_FOLLOWUP_PROMPT_ERROR]', error);
    return res.status(500).json({ error: error.message });
  }
}

async function getExecutiveInsights(req, res) {
  try {
    const aiExecutiveInsightService = require('../../../services/aiExecutiveInsightService');
    const companyId = req.query?.companyId || req.headers?.['x-company-id'] || 'default';
    const insight = await aiExecutiveInsightService.getLatestInsight(companyId);
    return res.status(200).json({ success: true, data: insight });
  } catch (error) {
    console.error('[AI_CTRL] Error getting executive insights:', error);
    return res.status(500).json({ success: false, error: error.message || 'Erro ao gerar insights de IA' });
  }
}

async function listTestSessions(req, res) {
  try {
    const companyId = req.authTenantId || 'default';
    const conversationMemoryEngine = require('../../../services/conversationMemoryEngine');
    const data = await conversationMemoryEngine.listResumableConversationsForSandbox({
      companyId,
      storeId: req.query?.storeId || null,
      sessionId: req.query?.sessionId || null,
      agentKey: req.query?.agentKey || null,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error('[AI_CTRL] listTestSessions error:', error);
    return res.status(500).json({ success: false, error: error.message || 'Erro ao listar simulações e conversas' });
  }
}

async function resetTestSession(req, res) {
  try {
    const companyId = req.authTenantId || 'default';
    const clientSessionId = String(req.body?.clientSessionId || '').trim();
    const storeId = req.body?.storeId ? String(req.body.storeId).trim() : null;
    const sessionId = req.body?.sessionId || (storeId ? `sandbox:${storeId}` : null);

    if (clientSessionId) {
      const conversationMemoryEngine = require('../../../services/conversationMemoryEngine');
      await conversationMemoryEngine.resetOperationalConversationState({
        companyId,
        sessionId,
        contactId: clientSessionId,
      });
    }
    try {
      require('../../../services/ai.service').clearResponseCache();
    } catch (_) {}

    return res.status(200).json({
      success: true,
      newClientSessionId: `sandbox_${Date.now()}`,
    });
  } catch (error) {
    console.error('[AI_CTRL] resetTestSession error:', error);
    return res.status(500).json({ success: false, error: error.message || 'Erro ao reiniciar simulação' });
  }
}

async function loadTestSession(req, res) {
  try {
    const companyId = req.authTenantId || 'default';
    const { query } = require('../../infrastructure/config/database');
    const conversationMemoryEngine = require('../../../services/conversationMemoryEngine');
    const storeId = req.body?.storeId ? String(req.body.storeId).trim() : null;
    const agentKey = req.body?.agentKey ? String(req.body.agentKey).trim() : null;
    const agentName = req.body?.agentName ? String(req.body.agentName).trim() : null;
    const requestedConversationId = req.body?.conversationId ? String(req.body.conversationId).trim() : null;
    const requestedClientSessionId = req.body?.clientSessionId ? String(req.body.clientSessionId).trim() : null;

    if (requestedConversationId) {
      const convRes = await query(
        `SELECT c.id, c.session_id, l.name, l.phone
         FROM conversations c
         LEFT JOIN leads l ON l.id = c.lead_id AND l.company_id = c.company_id
         WHERE c.company_id = $1 AND c.id::text = $2
         LIMIT 1`,
        [companyId, requestedConversationId]
      );
      const conv = convRes.rows[0];
      if (!conv) {
        return res.status(404).json({ success: false, error: 'Conversa não encontrada para esta empresa.' });
      }

      const msgsRes = await query(
        `SELECT id, text, from_me, type, media_url, timestamp, analysis_json
         FROM messages
         WHERE company_id = $1 AND conversation_id::text = $2
         ORDER BY timestamp DESC
         LIMIT 24`,
        [companyId, requestedConversationId]
      );
      const chronMessages = (msgsRes.rows || [])
        .reverse()
        .map((m) => ({
          id: String(m.id || `${Date.now()}_${Math.random()}`),
          role: m.from_me ? 'assistant' : 'user',
          sender: m.from_me ? 'agent' : 'user',
          content: String(m.text || ''),
          timestamp: m.timestamp ? new Date(m.timestamp).toISOString() : null,
          operationalReasoning: m.analysis_json?.operationalReasoning || null,
        }))
        .filter((m) => m.content.trim().length > 0);

      const priorState = await conversationMemoryEngine.loadOperationalConversationState({
        companyId,
        storeId,
        sessionId: conv.session_id || (storeId ? `sandbox:${storeId}` : 'main'),
        contactId: String(conv.phone || conv.id),
        phone: conv.phone || '',
        customerName: conv.name || 'Cliente',
        agentKey,
        agentName,
      });

      const targetClientSessionId = `sandbox_resume_${conv.id}_${Date.now()}`;
      const targetSandboxSession = storeId ? `sandbox:${storeId}` : 'sandbox:default';
      const clonedState = {
        ...priorState,
        companyId,
        sessionId: targetSandboxSession,
        storeId: storeId || priorState?.storeId || null,
        agentKey: agentKey || priorState?.agentKey || null,
        agentName: agentName || priorState?.agentName || null,
        customer: {
          contactId: targetClientSessionId,
          phone: targetClientSessionId,
          name: conv.name || priorState?.customer?.name || 'Cliente (Simulação)',
        },
      };
      await conversationMemoryEngine.saveOperationalConversationState({
        companyId,
        storeId: storeId || priorState?.storeId || null,
        sessionId: targetSandboxSession,
        contactId: targetClientSessionId,
        state: clonedState,
        messages: chronMessages,
      });

      return res.status(200).json({
        success: true,
        clientSessionId: targetClientSessionId,
        sessionId: targetSandboxSession,
        messages: chronMessages,
        operationalState: clonedState,
      });
    }

    if (requestedClientSessionId) {
      const targetScope = storeId ? `sandbox:${storeId}` : null;
      const memRes = await query(
        `SELECT session_id, messages, metrics
         FROM ai_conversation_memory
         WHERE company_id = $1 AND contact_id = $2 AND ($3::text IS NULL OR session_id = $3)
         ORDER BY updated_at DESC NULLS LAST
         LIMIT 1`,
        [companyId, requestedClientSessionId, targetScope]
      );
      const row = memRes.rows[0];
      if (!row) {
        return res.status(404).json({ success: false, error: 'Simulação salva não encontrada.' });
      }
      const messages = Array.isArray(row.messages) ? row.messages : [];
      const operationalState = row.metrics?.operationalState || null;
      return res.status(200).json({
        success: true,
        clientSessionId: requestedClientSessionId,
        sessionId: row.session_id,
        messages,
        operationalState,
      });
    }

    return res.status(400).json({ success: false, error: 'Informe clientSessionId ou conversationId para carregar.' });
  } catch (error) {
    console.error('[AI_CTRL] loadTestSession error:', error);
    return res.status(500).json({ success: false, error: error.message || 'Erro ao carregar conversa no sandbox' });
  }
}

module.exports = {
  evolveAgent,
  getAgentLearning,
  answerLearningEvent,
  applyLearningAnswer,
  ignoreLearningEvent,
  getAgentEvolution,
  detectAgentGaps,
  transcribe,
  testVoice,
  architectFullScan,
  assistantChat,
  applyLearningSuggestion,
  architectureMap,
  copilotSuperPrompt,
  systemHealth,
  systemDiagnostics,
  systemStatus,
  uiAnalyze,
  getExecutiveInsights,
  featureRoadmap,
  analyzeProjectDoc,
  codeCuration,
  createModule,
  createFeature,
  disable,
  editLearningSuggestion,
  enable,
  generateProjectPages,
  getFrontendErrorLogs,
  getPrompt,
  systemRegistry,
  ignoreLearningSuggestion,
  learningDashboard,
  logFrontendError,
  assistantCommand,
  runDevCoreTask,
  fixSystemIssues,
  generateFullPages,
  generateFullstackModule,
  pipelineList,
  pipelineRefresh,
  projectAnalyze,
  projectStatus,
  promptHistory,
  reply,
  replicateProjectPage,
  runAITests,
  runLearningAnalysis,
  savePrompt,
  status,
  toggle,
  getAiLogs,
  getAiMetrics,
  getZaiUsage,
  rechargeZaiUsage,
  testReply,
  listTestSessions,
  resetTestSession,
  loadTestSession,
  compareBehaviorReplies,
  testProviders,
  getProviderModels,
  refinePrompt,
  analyzeUploadedMedia,
  generateFollowUpPrompt,
};
