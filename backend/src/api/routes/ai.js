const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');

router.post('/ai/enable', aiController.enable);
router.post('/ai/disable', aiController.disable);
router.post('/ai/toggle', aiController.toggle);
router.get('/ai/status', aiController.status);
router.get('/ai/logs', aiController.getAiLogs);
router.get('/ai/metrics', aiController.getAiMetrics);
router.get('/ai/executive-insights', aiController.getExecutiveInsights);
router.get('/ai/usage/zai', aiController.getZaiUsage);
router.post('/ai/usage/zai/recharge', aiController.rechargeZaiUsage);
router.post('/ai/test', aiController.testReply);
router.get('/ai/test/sessions', aiController.listTestSessions);
router.post('/ai/test/sessions/reset', aiController.resetTestSession);
router.post('/ai/test/sessions/load', aiController.loadTestSession);
router.post('/ai/test/compare', aiController.compareBehaviorReplies);
router.post('/ai/refine-prompt', aiController.refinePrompt);
router.post('/ai/transcribe', aiController.transcribe);
router.post('/ai/providers/test', aiController.testProviders);
router.get('/ai/providers/:providerId/models', aiController.getProviderModels);
router.get('/ai/prompt', aiController.getPrompt);
router.post('/ai/prompt', aiController.savePrompt);
router.get('/ai/learning/dashboard', aiController.learningDashboard);
router.post('/ai/learning/analyze', aiController.runLearningAnalysis);
router.post('/ai/learning/:id/apply', aiController.applyLearningSuggestion);
router.put('/ai/learning/:id', aiController.editLearningSuggestion);
router.post('/ai/learning/:id/ignore', aiController.ignoreLearningSuggestion);

// Frontend compatibility aliases to resolve 404s
router.post('/ai/learning/suggestions/:id/approve', aiController.applyLearningSuggestion);
router.post('/ai/learning/suggestions/:id/reject', aiController.ignoreLearningSuggestion);
router.post('/ai/learning/train', aiController.runLearningAnalysis);
router.get('/ai/prompt-history', aiController.promptHistory);
router.get('/ai/project-analyze', aiController.projectAnalyze);
router.get('/ai/architecture-map', aiController.architectureMap);
router.get('/ai/architect/full-scan', aiController.architectFullScan);
router.get('/ai/copilot-super-prompt', aiController.copilotSuperPrompt);
router.get('/ai/ui-analyze', aiController.uiAnalyze);
router.get('/ai/feature-roadmap', aiController.featureRoadmap);
router.get('/ai/system-health', aiController.systemHealth);
router.get('/ai/system-diagnostics', aiController.systemDiagnostics);
router.get('/ai/system-status', aiController.systemStatus);
router.get('/ai/system-registry', aiController.systemRegistry);
router.get('/ai/project-status', aiController.projectStatus);
router.post('/ai/pipeline/refresh', aiController.pipelineRefresh);
router.get('/ai/pipeline', aiController.pipelineList);
router.post('/ai/replicate-page', aiController.replicateProjectPage);
router.post('/ai/page-loop', aiController.generateProjectPages);
router.post('/ai/doc-analyze', aiController.analyzeProjectDoc);
router.post('/ai/chat', aiController.assistantChat);
router.post('/ai/assistant/command', aiController.assistantCommand);
router.post('/ai/reply', aiController.reply);
router.post('/ai/dev-core/task', aiController.runDevCoreTask);
router.post('/ai/fix-system-issues', aiController.fixSystemIssues);
router.post('/ai/create-feature', aiController.createFeature);
router.post('/ai/create-module', aiController.createModule);
router.post('/ai/generate/fullstack-module', aiController.generateFullstackModule);
router.post('/ai/generate/full-pages', aiController.generateFullPages);
router.get('/ai/code-curation', aiController.codeCuration);
router.post('/ai/run-tests', aiController.runAITests);
router.post('/ai/log-error', aiController.logFrontendError);
router.get('/ai/error-logs', aiController.getFrontendErrorLogs);
router.post('/ai/voices/test', aiController.testVoice);
router.post('/ai/analyze-media', aiController.analyzeUploadedMedia);
router.post('/ai/generate-followup-prompt', aiController.generateFollowUpPrompt);
function requireCompanyAdmin(req, res, next) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  const role = String(req.auth?.role || '').trim().toLowerCase();
  const companyAdmin = role === 'admin';
  const scopedMaster = ['master', 'master_admin'].includes(role)
    && String(req.adminCompanyContext || '').trim() === companyId;
  if (!companyAdmin && !scopedMaster) {
    return res.status(403).json({ success: false, error: 'Acesso administrativo da empresa obrigatório.' });
  }
  return next();
}

router.post('/ai/agent-evolve', requireCompanyAdmin, aiController.evolveAgent);
router.get('/ai/agent-evolution/:key', aiController.getAgentEvolution);
router.post('/ai/agent-detect-gaps/:key', requireCompanyAdmin, aiController.detectAgentGaps);
router.get('/ai/agent-learning/:key', aiController.getAgentLearning);
router.post('/ai/agent-learning/:id/answer', aiController.answerLearningEvent);
router.post('/ai/agent-learning/:id/apply', aiController.applyLearningAnswer);
router.post('/ai/agent-learning/:id/ignore', aiController.ignoreLearningEvent);
router.post('/ai/agent-evolve/sync-manual', requireCompanyAdmin, async (req, res) => {
  try {
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const humanAttendanceLearner = require('../../ai/evolutionary/humanAttendanceLearner');
    const result = await humanAttendanceLearner.mineAndEvolveFromManualAttendance({ companyId, limit: Number(req.body?.limit) || 300 });
    res.json({ success: result.ok, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.get('/ai/agent-evolve/learned-patterns', requireCompanyAdmin, async (req, res) => {
  try {
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const humanAttendanceLearner = require('../../ai/evolutionary/humanAttendanceLearner');
    const patterns = await humanAttendanceLearner.getLearnedPatterns({ companyId });
    res.json({ success: true, data: patterns });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/attendants/learn-from-human-history', requireCompanyAdmin, async (req, res) => {
  try {
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const humanAttendantLearningService = require('../../../services/humanAttendantLearningService');
    const result = await humanAttendantLearningService.analyzeAndAbsorbStoreHumanConversations({
      companyId,
      storeId: req.body?.storeId || null,
      sessionId: req.body?.sessionId || 'main',
      attendantId: req.body?.attendantId || null,
      limitConversations: Number(req.body?.limitConversations) || 2000,
      activateAttendant: Boolean(req.body?.activateAttendant),
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/conversations/sync-operational-state', requireCompanyAdmin, async (req, res) => {
  try {
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const conversationStateSyncService = require('../../../services/conversationStateSyncService');
    const result = await conversationStateSyncService.syncAllStoreConversationsAndBuildRecoveryList({
      companyId,
      storeId: req.body?.storeId || null,
      sessionId: req.body?.sessionId || 'main',
      activeHumanWindowHours: Number(req.body?.activeHumanWindowHours) || 48,
      idleRecoveryWindowHours: Number(req.body?.idleRecoveryWindowHours) || 48,
      createRecoveryCampaign: req.body?.createRecoveryCampaign !== false,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Conversation analysis endpoint used by frontend lead panel
router.post('/ai/analyze-conversation', async (req, res) => {
  try {
    const { conversationId } = req.body;
    if (!conversationId) return res.status(400).json({ error: 'conversationId required' });
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ error: 'Authentication required' });
    
    const { query } = require('../../infrastructure/config/database');
    const result = await query(
      `SELECT c.id, c.session_id, c.summary, c.lead_temperature, c.lead_intent, c.lead_confidence,
              c.funnel_stage, c.next_action, c.tags, l.phone
       FROM conversations c
       LEFT JOIN leads l ON c.lead_id = l.id AND l.company_id = c.company_id
       WHERE c.id = $1 AND c.company_id = $2`,
      [conversationId, companyId]
    );
    const conversation = result.rows[0];
    if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

    // Project only messages already persisted by the canonical inbound/outbound paths.
    if (conversation.session_id) {
      const aiMemoryEngine = require('../../../services/aiMemoryEngine');
      await aiMemoryEngine.projectPending(companyId, conversation.session_id, 100, conversation.phone);
    }

    res.json({
      success: true,
      data: {
            conversationId,
            summary: conversation.summary || '',
            temperature: conversation.lead_temperature || 'cold',
            intent: conversation.lead_intent || 'unknown',
            confidence: conversation.lead_confidence || 0,
            funnelStage: conversation.funnel_stage || 'new_lead',
            nextAction: conversation.next_action || 'follow_up',
            tags: conversation.tags || [],
          },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manual suggestions use the saved conversation and agent; never dispatch messages.
router.post('/ai/generate-response', async (req, res) => {
  try {
    const companyId = req.authTenantId;
    if (!companyId) return res.status(401).json({ success: false, error: 'Authentication required' });
    const conversationId = req.body?.conversationId;
    if (!conversationId) return res.status(400).json({ success: false, error: 'conversationId required' });
    const { query } = require('../../infrastructure/config/database');
    const conversation = (await query('SELECT id, session_id, agent_name FROM conversations WHERE id=$1 AND company_id=$2', [conversationId, companyId])).rows[0];
    if (!conversation) return res.status(404).json({ success: false, error: 'Conversa não encontrada.' });
    await require('../../../services/aiMemoryEngine').assertSession(companyId, conversation.session_id);
    const agentsService = require('../../ai/agents/services/aiAgentService');
    const agents = await agentsService.listAgents(companyId);
    const selected = agents.find(a => a.key === conversation.agent_name || a.name === conversation.agent_name)
      || (!conversation.agent_name ? agents.find(a => a.active !== false && a.sessionIds?.includes(conversation.session_id)) : null);
    if (!selected) return res.status(409).json({ success: false, error: 'Selecione um agente para esta conversa.' });
    const rows = (await query("SELECT COALESCE(content, text, '') AS content, from_me FROM messages WHERE conversation_id=$1 AND company_id=$2 ORDER BY timestamp DESC, id DESC LIMIT 20", [conversationId, companyId])).rows.reverse();
    const latest = [...rows].reverse().find(item => !item.from_me && item.content?.trim());
    if (!latest) return res.status(409).json({ success: false, error: 'Esta conversa ainda não tem mensagem do cliente para responder.' });
    const { testAIConnection } = require('../../../services/ai.service');
    const result = await testAIConnection({ store: req.app.locals.store, companyId, sessionId: conversation.session_id, agentKey: selected.key, message: latest.content, history: rows.filter(item => item !== latest).map(item => ({ role: item.from_me ? 'assistant' : 'user', content: item.content || '' })) });
    if (!result?.ok || !result.response?.trim()) return res.status(503).json({ success: false, error: result?.error || 'A IA não retornou uma sugestão.' });
    return res.json({ success: true, data: { response: result.response.trim(), agentKey: selected.key } });
  } catch (error) {
    return res.status(503).json({ success: false, error: error.message || 'Não foi possível gerar a sugestão.' });
  }
});

// GET conversation memory from Postgres or Fallback
router.get('/ai/conversation-memory/:contactId', async (req, res) => {
  try {
    const { contactId } = req.params;
    if (!contactId || !req.authTenantId || !req.query.sessionId) return res.status(400).json({ error: 'contactId e sessionId são obrigatórios.' });
    await require('../../../services/aiMemoryEngine').assertSession(req.authTenantId,req.query.sessionId);

    let entry = null;
    {
      const { query } = require('../../infrastructure/config/database');
      const result = await query(
        `SELECT contact_id, phone, name, intent, sentiment, tags, summary, metrics, messages, last_updated
         FROM ai_conversation_memory
         WHERE contact_id = $1 AND company_id=$2 AND session_id=$3`,
        [contactId,req.authTenantId,req.query.sessionId]
      );
      if (result.rows.length > 0) {
        const row = result.rows[0];
        entry = {
          contact_id: row.contact_id,
          phone: row.phone,
          name: row.name,
          intent: row.intent || 'information',
          sentiment: row.sentiment || 'neutral',
          tags: row.tags || [],
          summary: row.summary || '',
          metrics: typeof row.metrics === 'object' ? row.metrics : {},
          messages: Array.isArray(row.messages) ? row.messages : [],
          last_updated: row.last_updated ? new Date(row.last_updated).toISOString() : null,
        };
      }
    }

    if (!entry) {
      return res.json({
        success: false,
        error: 'Conversation memory not found',
      });
    }

    res.json({
      success: true,
      data: entry,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// === AI Follow-up & Recovery ===
router.post('/ai/followup-plan', async (req, res) => {
  try {
    const aiFollowupEngine = require('../../../services/aiFollowupEngine');
    const { conversationId, phone } = req.body || {};
    const result = await aiFollowupEngine.generateFollowupPlan({ conversationId, phone });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/recovery-approach', async (req, res) => {
  try {
    const aiFollowupEngine = require('../../../services/aiFollowupEngine');
    const { conversationId, phone, lastTopic } = req.body || {};
    const result = await aiFollowupEngine.generateRecoveryApproach({ conversationId, phone, lastTopic });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// === ZAPFLOW AI Voices Endpoints ===
router.get('/ai/voices', (req, res) => {
  try {
    const aiVoiceEngine = require('../../../services/aiVoiceEngine');
    res.json({ success: true, voices: aiVoiceEngine.listVoices() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/voices/profiles', (req, res) => {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
  try {
    const aiVoiceEngine = require('../../../services/aiVoiceEngine');
    const { agentId, voiceId, params } = req.body || {};
    const profile = aiVoiceEngine.saveVoiceProfile({ agentId, voiceId, params, companyId: req.authTenantId });
    res.json({ success: true, data: profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/voices/test-synthesis', async (req, res) => {
  try {
    const aiVoiceEngine = require('../../../services/aiVoiceEngine');
    const { voiceId, text, params } = req.body || {};
    const result = await aiVoiceEngine.synthesizeVoicePreview({ voiceId, text, params });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// === Lead Knowledge Graph Endpoint ===
router.get('/ai/lead-knowledge-graph/:leadId', async (req, res) => {
  try {
    const { leadId } = req.params;
    const { query } = require('../../infrastructure/config/database');
    const companyId = req.authTenantId;
    if(!companyId) return res.status(401).json({error:'Autenticação obrigatória.'});

    // 1. Lead — real. name/phone live on `leads`; funnel/temperature on `conversations`.
    const leadRes = await query(
      `SELECT c.id, c.lead_temperature, c.lead_intent, c.funnel_stage, c.summary,
              c.tags, c.agent_name, c.company_id, c.session_id, l.name, l.phone
       FROM conversations c
       LEFT JOIN leads l ON l.id = c.lead_id
       WHERE c.company_id=$2 AND (c.id::text=$1 OR (l.phone=$1 AND c.session_id=$3))
       LIMIT 1`,
      [String(leadId),companyId,req.query.sessionId || null]
    ).catch(() => ({ rows: [] }));

    let lead = leadRes.rows[0] || null;
    if (!lead) {
      const fallbackLeadRes = await query(
        `SELECT id, name, phone, company_id FROM leads WHERE company_id = $2 AND (id::text = $1 OR phone = $1) LIMIT 1`,
        [String(leadId), companyId]
      ).catch(() => ({ rows: [] }));
      lead = fallbackLeadRes.rows[0] || null;
    }
    if(!lead) return res.status(404).json({error:'Contato não encontrado.'});
    const name = lead?.name || 'Cliente';
    const phone = lead?.phone || String(leadId);
    const company = lead?.company_id || companyId;

    const nodes = [];
    const edges = [];

    const leadDetails = [
      phone ? `WhatsApp: ${phone}` : null,
      lead?.funnel_stage ? `Funil: ${lead.funnel_stage}` : null,
      lead?.lead_temperature ? `Temperatura: ${lead.lead_temperature}` : null,
    ].filter(Boolean).join(' • ') || `WhatsApp: ${phone}`;
    nodes.push({ id: 'node-lead', label: name, category: 'Lead', type: 'lead', details: leadDetails, icon: 'user' });

    // 2. Agent — real, from conversations.agent_name
    if (lead?.agent_name) {
      nodes.push({ id: 'node-agent', label: lead.agent_name, category: 'Atendente', type: 'agent', details: 'Atendente IA responsável', icon: 'robot' });
      edges.push({ source: 'node-agent', target: 'node-lead', label: 'Atendeu Cliente' });
    }

    // 4. Memory nodes — real, agent_memory_nodes filtered by contact phone
    try {
      const memRes = await query(
        `SELECT contact_id AS node_key, 'episode' AS node_type, name AS label, summary AS content FROM ai_conversation_memory
         WHERE company_id=$1 AND phone=$2 AND session_id=$3 ORDER BY last_updated DESC LIMIT 12`,
        [company, phone, lead.session_id]
      );
      memRes.rows.forEach((mem, idx) => {
        const isProduct = mem.node_type === 'product_media' || mem.node_type === 'concept';
        const nid = `node-mem-${idx}`;
        nodes.push({
          id: nid,
          label: mem.label || mem.node_key,
          category: isProduct ? 'Produto/Interesse' : 'Memória IA',
          type: isProduct ? 'product' : 'memory',
          details: (mem.content || '').slice(0, 120) || 'Registro de memória',
          icon: isProduct ? 'package' : 'brain',
        });
        edges.push({ source: 'node-lead', target: nid, label: isProduct ? 'Interessado em' : 'Memória registrada' });
      });
    } catch {
      // agent_memory_nodes pode não existir em bases antigas — ignora
    }

    // 5. Persistent facts (ai_memory_long) — real, keyed by chat_id = phone
    try {
      const factRes = await query(
        `SELECT category, content FROM ai_memory_long
         WHERE chat_id = $1 AND company_id=$2 AND session_id=$3 ORDER BY updated_at DESC NULLS LAST LIMIT 8`,
        [phone.replace(/\D/g, ''),company,lead.session_id]
      );
      if (factRes.rows.length > 0) {
        nodes.push({ id: 'node-memory-facts', label: 'Memória Permanente', category: 'IA Memory', type: 'memory', details: `${factRes.rows.length} fato(s)/objeção(ões) registrados`, icon: 'brain' });
        edges.push({ source: 'node-lead', target: 'node-memory-facts', label: 'Contexto persistente' });
      }
    } catch {
      // ai_memory_long pode não existir — ignora
    }

    res.json({ success: true, data: { nodes, edges, lead: lead ? { name, phone } : null } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// === Lead Reactivation with AI ===
router.get('/ai/lead-reactivation-analysis', async (req, res) => {
  try {
    const leadReactivationService = require('../../../services/leadReactivationService');
    const companyId = req.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    const result = await leadReactivationService.analyzeLeadsForReactivation(companyId);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai/reactivate-leads', async (req, res) => {
  try {
    const leadReactivationService = require('../../../services/leadReactivationService');
    const companyId = req.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    const { actions } = req.body || {};
    if (!Array.isArray(actions) || actions.length === 0) {
      return res.status(400).json({ success: false, error: 'actions array is required' });
    }
    const result = await leadReactivationService.executeReactivations(actions, companyId);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/ai/queue-stats', async (req, res) => {
  try {
    const reactivationService = require('../../../services/reactivationService');
    const companyId = req.companyId || process.env.DEFAULT_COMPANY_ID || 'default';
    const stats = await reactivationService.getQueueStats(companyId);
    res.json({ success: true, ...stats });
  } catch (err) {
    res.status(500).json({ success: false, customersWaiting: 0, messagesSentToday: 0 });
  }
});

module.exports = router;
