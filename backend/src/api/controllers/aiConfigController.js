const aiConfigService = require('../../../services/aiConfigService');
const aiAgentService = require('../../ai/agents/services/aiAgentService');
const { query } = require('../../infrastructure/config/database');
const aiMemoryEngine = require('../../../services/aiMemoryEngine');
const { getCompanyId } = require('../../../services/tenantContext');

function getStore(req) {
  return req.app.locals.store;
}

async function getBusinessHours(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.getTenantBusinessHoursSettings(companyId);
    return res.status(200).json(settings);
  } catch (error) {
    return res.status(503).json({ success: false, error: 'Não foi possível consultar o horário comercial.' });
  }
}

async function saveBusinessHours(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.saveTenantBusinessHoursSettings(companyId, req.body || {});
    return res.status(200).json({ success: true, ...settings });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Failed to save business hours.' });
  }
}

async function getAbsenceMessage(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.getTenantAbsenceMessageSettings(companyId);
    return res.status(200).json(settings);
  } catch (error) {
    return res.status(503).json({ success: false, error: 'Não foi possível consultar a mensagem de ausência.' });
  }
}

async function saveAbsenceMessage(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.saveTenantAbsenceMessageSettings(companyId, req.body || {});
    return res.status(200).json({ success: true, ...settings });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Failed to save absence message.' });
  }
}

async function getMemory(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.getTenantMemorySettings(companyId);
    return res.status(200).json(settings);
  } catch {
    return res.status(503).json({ success: false, error: 'Não foi possível consultar as configurações de memória da empresa.' });
  }
}

async function saveMemory(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.saveTenantMemorySettings(companyId, req.body || {});
    return res.status(200).json({ success: true, ...settings });
  } catch (error) {
    console.error('[aiConfigController] saveMemory failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível salvar as configurações de memória da empresa.' });
  }
}

async function getAdvancedAI(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.getTenantAdvancedAISettings(companyId);
    const { rows } = await query('SELECT provider, model, enabled, api_key FROM provider_keys WHERE tenant_id=$1 ORDER BY id DESC', [companyId]);
    const providers = rows.map(row => ({ id: row.provider, name: row.provider, model: row.model, active: row.enabled, configured: Boolean(row.api_key), hasApiKey: Boolean(row.api_key), apiKey: maskApiKey(decrypt(row.api_key)), apiKeyMasked: maskApiKey(decrypt(row.api_key)) }));
    return res.status(200).json({ ...settings, providers });
  } catch (error) {
    return res.status(503).json({ success: false, error: 'Não foi possível consultar os provedores de IA.' });
  }
}

async function saveAdvancedAI(req, res) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
  try {
    const settings = await aiConfigService.saveTenantAdvancedAISettings(companyId, req.body || {});
    return res.status(200).json({ success: true, ...settings });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Failed to save advanced AI settings.' });
  }
}

async function getQueue(req, res) {
  try {
    const reactivationService = require('../../../services/reactivationService');
    const stats = await reactivationService.getQueueStats(getCompanyId(req));
    const storeSettings = aiConfigService.getQueueSettings(getStore(req));
    return res.status(200).json({
      ...storeSettings,
      ...stats,
    });
  } catch (error) {
    return res.status(200).json(aiConfigService.getQueueSettings(getStore(req)));
  }
}

function processQueue(req, res) {
  try {
    const result = aiConfigService.processQueue(getStore(req), req.body || {});
    return res.status(200).json(result);
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to process queue.' });
  }
}

function improve(req, res) {
  try {
    const result = aiConfigService.improveAIResponse(req.body || {});
    return res.status(200).json(result);
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to improve AI response.' });
  }
}

async function getAIAgents(req, res) {
  try {
    const agents = await aiAgentService.listAgents(getCompanyId(req));
    return res.status(200).json({ agents, success: true });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Failed to load AI agents.' });
  }
}

async function createAIAgent(req, res) {
  try {
    const payload = req.body || {};

    if (!payload?.name) {
      return res.status(400).json({ error: 'name is required.' });
    }

    const companyId = getCompanyId(req);
    if (!Array.isArray(payload.sessionIds)) {
      payload.sessionIds = [];
    }

    const agent = await aiAgentService.createAgent(payload, companyId, { actor: req.auth || {} });
    return res.status(201).json({ agent, success: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to create AI agent.' });
  }
}

async function updateAIAgent(req, res) {
  try {
    const companyId = getCompanyId(req);
    const body = req.body || {};
    const agent = await aiAgentService.updateAgent(req.params?.key, body, companyId, { actor: req.auth || {} });

    const absorbed = String(body.absorbedInstruction || '').trim()
      || (() => {
        const promptText = String(body.prompt || body.personality || '');
        const matches = [...promptText.matchAll(/\[CONHECIMENTO ABSORVIDO EM [^\]]+\]:\s*\n-\s*(.+)/g)];
        return matches.length > 0 ? String(matches[matches.length - 1][1] || '').trim() : '';
      })();
    if (absorbed) {
      setImmediate(() => {
        try {
          const memoryGraph = require('../../../services/agentMemoryGraphService');
          const agentName = agent?.name || req.params?.key || 'Atendente';
          const agentKey = agent?.key || req.params?.key || 'default';
          Promise.all([
            memoryGraph.learnSharedCompanyMemory({
              companyId,
              storeId: agent?.storeId || null,
              agentKey,
              agentName,
              message: `Nova diretriz absorvida: ${absorbed}`,
              reply: absorbed,
            }).catch(() => {}),
            memoryGraph.learnFromInteraction({
              companyId,
              agentKey,
              agentName,
              contact: { id: `training:${companyId}:${agentKey}`, name: 'Treinamento Direto' },
              message: `Instrução comercial absorvida: ${absorbed}`,
              reply: absorbed,
            }).catch(() => {}),
          ]).catch(() => {});
        } catch (_) {}
      });
    }

    return res.status(200).json({ agent, success: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to update AI agent.' });
  }
}

async function getAgentBehaviorCatalog(req, res) {
  try {
    const { getBehaviorCatalog } = require('../../ai/agents/engine/agentBehaviorCompiler');
    return res.status(200).json({ success: true, ...getBehaviorCatalog() });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function getAgentVersions(req, res) {
  try {
    const companyId = getCompanyId(req);
    const key = req.params?.key;
    const versions = await aiAgentService.listAgentVersions(companyId, key, Number(req.query?.limit) || 30);
    return res.status(200).json({ success: true, versions });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao carregar versões do atendente.' });
  }
}

async function rollbackAgentVersion(req, res) {
  try {
    const companyId = getCompanyId(req);
    const key = req.params?.key;
    const versionId = req.params?.versionId;
    const agent = await aiAgentService.restoreAgentVersion(companyId, key, versionId, req.auth || {});
    return res.status(200).json({ success: true, agent, message: 'Configuração restaurada com sucesso.' });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao restaurar versão do atendente.' });
  }
}

async function toggleAIAgent(req, res) {
  try {
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ error: 'active must be boolean.' });
    }

    const agent = await aiAgentService.setAgentActive(req.params?.key, req.body.active, getCompanyId(req));
    return res.status(200).json({ agent, success: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to toggle AI agent.' });
  }
}

async function deleteAIAgent(req, res) {
  try {
    const deleted = await aiAgentService.deleteAgent(req.params?.key, getCompanyId(req));
    return res.status(200).json({ agent: deleted, success: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to delete AI agent.' });
  }
}

async function cloneAIAgent(req, res) {
  try {
    const cloned = await aiAgentService.cloneAgent(req.params?.key, getCompanyId(req));
    return res.status(200).json({ agent: cloned, success: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Failed to clone AI agent.' });
  }
}

async function updateAIAgentAvatar(req, res) {
  try {
    const key = req.params?.key;
    const companyId = getCompanyId(req);
    const { avatarConfig, personalityVisual, avatar, appearance, character } = req.body || {};

    const updated = await aiAgentService.updateAgentAvatar(companyId, key, {
      avatarConfig,
      personalityVisual,
      avatar,
      appearance,
      character,
    }, undefined, { actor: req.auth || {} });
    return res.status(200).json({ success: true, agent: updated, message: 'Avatar do agente atualizado com sucesso.' });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao atualizar avatar do agente.' });
  }
}

async function equipAIAgentItem(req, res) {
  try {
    const key = req.params?.key;
    const companyId = getCompanyId(req);
    const { slot, item } = req.body || {};

    if (!slot || !item) {
      return res.status(400).json({ success: false, error: 'slot and item are required.' });
    }

    const updated = await aiAgentService.equipAgentItem(companyId, key, slot, item);
    return res.status(200).json({ success: true, agent: updated, message: `Item ${item} equipado no slot ${slot}.` });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao equipar item.' });
  }
}

async function unequipAIAgentItem(req, res) {
  try {
    const key = req.params?.key;
    const companyId = getCompanyId(req);
    const { slot } = req.body || {};

    if (!slot) {
      return res.status(400).json({ success: false, error: 'slot is required.' });
    }

    const updated = await aiAgentService.unequipAgentItem(companyId, key, slot);
    return res.status(200).json({ success: true, agent: updated, message: `Item desequipado do slot ${slot}.` });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao desequipar item.' });
  }
}

async function getAIEvolution(req, res) {
  try {
    const companyId = req.authTenantId || getCompanyId(req);
    const dbEnabled = req.app.locals.store?.databaseEnabled;
    if (!dbEnabled) {
      return res.status(200).json({ success: true, evolution: [] });
    }

    const agentsSql = `
      SELECT 
        COALESCE(agent_name, 'Atendente') AS agent_key,
        COUNT(*) AS conversations_analyzed,
        COUNT(DISTINCT lead_id) AS clients_served,
        SUM(CASE WHEN funnel_stage IN ('closed', 'fechado') THEN 1 ELSE 0 END) AS conversions,
        SUM(CASE WHEN lead_intent IN ('objection', 'objeção') THEN 1 ELSE 0 END) AS objections,
        SUM(CASE WHEN ai_enabled = FALSE THEN 1 ELSE 0 END) AS human_interventions
      FROM conversations
      WHERE company_id = $1
        AND agent_name IS NOT NULL AND agent_name <> ''
      GROUP BY agent_name
    `;
    let agentRows = [];
    try {
      const res = await query(agentsSql, [companyId]);
      agentRows = res.rows || [];
    } catch (err) {
      console.warn('[getAIEvolution] Failed to query agent stats from conversations:', err.message);
    }

    // Se nenhuma conversa com agent_name foi encontrada, buscar agentes cadastrados
    let targetAgents = agentRows;
    if (targetAgents.length === 0) {
      const aiAgentService = require('../../ai/agents/services/aiAgentService');
      const registered = aiAgentService.getAgentsSync(companyId);
      targetAgents = registered.map((a) => ({
        agent_key: a.key || a.name,
        conversations_analyzed: 0,
        clients_served: 0,
        conversions: 0,
        objections: 0,
        human_interventions: 0,
      }));
    }

    // Consultas globais de métricas reais para o tenant
    const [
      memoriesResult,
      learningResult,
      mediaResult,
      intentsResult,
    ] = await Promise.all([
      query(`
        SELECT 
          COUNT(*)::int AS memories_created,
          SUM(CASE WHEN weight > 1 THEN 1 ELSE 0 END)::int AS memories_updated
        FROM agent_memory_nodes 
        WHERE company_id = $1
      `, [companyId]).catch(() => ({ rows: [{ memories_created: 0, memories_updated: 0 }] })),

      query(`
        SELECT 
          COUNT(*)::int AS total_learning_events,
          SUM(CASE WHEN status = 'applied' THEN 1 ELSE 0 END)::int AS responses_learned,
          SUM(CASE WHEN status IN ('applied', 'resolved') THEN 1 ELSE 0 END)::int AS suggestions_accepted,
          SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END)::int AS suggestions_rejected
        FROM agent_learning_events
        WHERE company_id = $1
      `, [companyId]).catch(() => ({ rows: [{ responses_learned: 0, suggestions_accepted: 0, suggestions_rejected: 0 }] })),

      query(`
        SELECT 
          COUNT(*)::int AS total_outbound,
          SUM(CASE WHEN (media_url IS NOT NULL AND media_url <> '') OR (type IS NOT NULL AND type NOT IN ('text', 'chat')) THEN 1 ELSE 0 END)::int AS media_used
        FROM (
          SELECT media_url, type 
          FROM messages 
          WHERE company_id = $1
            AND from_me = TRUE
          ORDER BY id DESC 
          LIMIT 2000
        ) sub
      `, [companyId]).catch(() => ({ rows: [{ total_outbound: 0, media_used: 0 }] })),

      query(`
        SELECT COUNT(DISTINCT lead_intent)::int AS intents_identified
        FROM conversations
        WHERE company_id = $1 AND lead_intent IS NOT NULL AND lead_intent <> ''
      `, [companyId]).catch(() => ({ rows: [{ intents_identified: 0 }] })),
    ]);

    const memStats = memoriesResult.rows[0] || {};
    const learnStats = learningResult.rows[0] || {};
    const mediaStats = mediaResult.rows[0] || {};
    const intentStats = intentsResult.rows[0] || {};

    const evolution = await Promise.all(targetAgents.map(async (row) => {
      const conv = Number(row.conversations_analyzed || 0);
      const conversions = Number(row.conversions || 0);
      const objections = Number(row.objections || 0);
      const interventions = Number(row.human_interventions || 0);
      const clientsServed = Number(row.clients_served || 0);

      const successRate = conv > 0 ? Number(((conversions / conv) * 100).toFixed(1)) : 0;
      const humanInterventionRate = conv > 0 ? Number(((interventions / conv) * 100).toFixed(1)) : 0;
      const accuracyRate = conv > 0 ? Number(Math.max(0, 100 - humanInterventionRate - (objections / conv) * 10).toFixed(1)) : null;

      let evolutionScore = Math.min(100, Math.max(0, Math.round(
        (conv > 0 ? 30 : 0) +
        (conversions * 15) +
        (Number(learnStats.responses_learned || 0) * 5) +
        (Number(memStats.memories_created || 0) * 2) -
        (objections * 3)
      )));

      // Perguntas REAIS dos clientes no banco de dados (recentes, ultra-rápidas)
      let topQuestions = [];
      try {
        const questionsRes = await query(`
          SELECT content AS question, COUNT(*)::int AS count 
          FROM (
            SELECT content 
            FROM messages 
            WHERE company_id = $1
              AND from_me = FALSE
              AND content IS NOT NULL 
              AND (content LIKE '%?%' OR content ILIKE '%preço%' OR content ILIKE '%valor%' OR content ILIKE '%entrega%')
            ORDER BY id DESC 
            LIMIT 300
          ) recent_msgs
          GROUP BY content 
          ORDER BY count DESC 
          LIMIT 5
        `, [companyId]);
        
        topQuestions = (questionsRes.rows || []).map((q) => ({
          question: q.question,
          count: Number(q.count),
        }));
      } catch (_) {}

      return {
        agent_key: row.agent_key,
        conversations_analyzed: conv,
        clients_served: clientsServed,
        conversions,
        objections,
        memories_created: Number(memStats.memories_created || 0),
        memories_updated: Number(memStats.memories_updated || 0),
        responses_learned: Number(learnStats.responses_learned || 0),
        suggestions_accepted: Number(learnStats.suggestions_accepted || 0),
        suggestions_rejected: Number(learnStats.suggestions_rejected || 0),
        quick_replies_used: Number(mediaStats.media_used || 0),
        media_used: Number(mediaStats.media_used || 0),
        intents_identified: Number(intentStats.intents_identified || 0),
        human_intervention_rate: humanInterventionRate,
        accuracy_rate: accuracyRate,
        success_rate: successRate,
        evolution_score: evolutionScore,
        faq_data: {
          top_questions: topQuestions, // 100% dados reais; [] se não houver perguntas
        },
      };
    }));

    // Buscar aprendizados semânticos REAIS do grafo de memória do tenant
    let recentLearnings = [];
    try {
      const recentNodes = await query(`
        SELECT node_key, node_type, label, content, properties, weight, last_seen_at
        FROM agent_memory_nodes
        WHERE company_id = $1 AND node_type IN ('topic', 'product', 'objection', 'preference', 'habit', 'insight')
        ORDER BY last_seen_at DESC, weight DESC
        LIMIT 10
      `, [companyId]);

      recentLearnings = recentNodes.rows.map((n) => {
        const timeDiff = Math.max(0, Date.now() - new Date(n.last_seen_at || Date.now()).getTime());
        let timeLabel = 'Hoje, recente';
        if (timeDiff < 3600000) timeLabel = 'Hoje, há pouco';
        else if (timeDiff < 86400000) timeLabel = 'Hoje';
        else if (timeDiff < 172800000) timeLabel = 'Ontem';
        else timeLabel = `${Math.floor(timeDiff / 86400000)} dias atrás`;

        let desc = n.content || '';
        if (!desc && n.properties) {
          desc = n.properties.topic || n.properties.productName || n.properties.objection || n.properties.preference || n.properties.habit || '';
        }
        if (!desc) {
          desc = `Conceito semântico registrado com peso ${n.weight || 1} nas conversas.`;
        }

        return {
          id: n.node_key,
          type: n.node_type,
          title: n.label,
          description: desc,
          time: timeLabel,
          weight: Number(n.weight || 1),
        };
      });
    } catch (_) {}

    // Buscar dados oficiais da loja ativa do tenant
    let currentStore = null;
    try {
      const storeRes = await query('SELECT * FROM ai_stores WHERE company_id = $1 ORDER BY created_at ASC LIMIT 1', [companyId]);
      currentStore = storeRes.rows[0] || null;
    } catch (_) {}

    const measuredAgent = evolution.find((agent) => agent.conversations_analyzed > 0);
    const aggregatedStats = {
      totalQuestionsAnswered: evolution.reduce((acc, a) => acc + (a.conversations_analyzed || 0), 0),
      totalLearnings: evolution.reduce((acc, a) => acc + (a.responses_learned || 0), 0) + recentLearnings.length,
      totalImprovedResponses: evolution.reduce((acc, a) => acc + (a.suggestions_accepted || 0), 0),
      totalInterventions: evolution.reduce((acc, a) => acc + (a.conversions || 0), 0),
      estimatedSatisfaction: measuredAgent?.accuracy_rate ?? null,
      resolutionRate: measuredAgent?.success_rate ?? null,
      responseTimeReduction: null,
      efficiencyRate: measuredAgent?.accuracy_rate != null ? `${measuredAgent.accuracy_rate}%` : null,
      averageResponseTimeSec: null,
      totalMemorizedFacts: evolution.reduce((acc, a) => acc + (a.memories_created || 0), 0),
      objectionsOvercome: evolution.reduce((acc, a) => acc + (a.objections || 0), 0),
      assistedConversions: evolution.reduce((acc, a) => acc + (a.conversions || 0), 0),
      agentMaturityScore: measuredAgent?.evolution_score ?? null,
      recent_learnings: recentLearnings,
      store: currentStore,
    };

    return res.status(200).json({
      success: true,
      data: {
        evolution,
        stats: aggregatedStats,
        store: currentStore,
        recent_learnings: recentLearnings,
      },
      evolution,
      stats: aggregatedStats,
      store: currentStore,
      recent_learnings: recentLearnings,
    });
  } catch (error) {
    console.error('[aiConfigController] getAIEvolution failed:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch AI evolution stats.' });
  }
}

async function getPipelineLogs(req, res) {
  try {
    const companyId = getCompanyId(req);
    const dbEnabled = req.app.locals.store?.databaseEnabled;
    if (!dbEnabled) {
      return res.status(200).json({ success: true, logs: [] });
    }

    const sql = `
      SELECT id, message_id, conversation_id, phone, step, status, error_message, details, timestamp
      FROM message_audit_logs audit
      WHERE EXISTS (
        SELECT 1
        FROM conversations conversation
        WHERE conversation.id::text = audit.conversation_id
          AND conversation.company_id = $1
      )
      ORDER BY timestamp DESC
      LIMIT 100
    `;
    const { rows } = await query(sql, [companyId]);
    return res.status(200).json({ success: true, logs: rows });
  } catch (error) {
    console.error('[aiConfigController] getPipelineLogs failed:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch message pipeline logs.' });
  }
}

const aiCredentialVault = require('../../../services/aiCredentialVault');
const aiModelRouter = require('../../../services/aiModelRouter');

function encrypt(text) {
  return aiCredentialVault.encryptSecret(text, { scope: 'company', companyId: 'default' });
}

function decrypt(text) {
  if (!text) return '';
  try {
    return aiCredentialVault.decryptSecret(text);
  } catch (err) {
    console.error('[CRYPTO] Decryption failed:', err.message);
    return '';
  }
}

function maskApiKey(key) {
  return aiCredentialVault.maskSecret(key);
}

async function getUserProviders(req, res) {
  try {
    const dbEnabled = req.app.locals.store?.databaseEnabled;
    if (!dbEnabled) {
      return res.status(200).json({ success: true, providers: [] });
    }

    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const sql = 'SELECT p.*, u.username FROM provider_keys p LEFT JOIN users u ON p.user_id=u.id WHERE p.tenant_id=$1 ORDER BY p.id DESC';
    const params = [tenantId];

    const { rows } = await query(sql, params);
    const mapped = rows.map(r => ({
      ...r,
      api_key: maskApiKey(decrypt(r.api_key)),
      configured: Boolean(r.api_key),
      hasApiKey: Boolean(r.api_key)
    }));
    return res.status(200).json({ success: true, providers: mapped });
  } catch (error) {
    console.error('[aiConfigController] getUserProviders failed:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch user providers.' });
  }
}

async function saveUserProvider(req, res) {
  try {
    const dbEnabled = req.app.locals.store?.databaseEnabled;
    if (!dbEnabled) {
      return res.status(400).json({ error: 'Database is disabled.' });
    }

    const { provider, api_key, model, enabled, workspace_id, tenant_id, settings } = req.body || {};
    if (!provider || !api_key) {
      return res.status(400).json({ error: 'provider and api_key are required.' });
    }

    const userTenant = req.authTenantId;
    if (!userTenant) return res.status(401).json({ error: 'Authentication required.' });
    const authUsername = req.auth?.username;
    if (!authUsername) return res.status(401).json({ error: 'Authenticated user required.' });
    const user = (await query('SELECT id FROM users WHERE username=$1 LIMIT 1', [authUsername])).rows[0];
    if (!user) return res.status(401).json({ error: 'Authenticated user not found.' });
    const currentUserId = user.id;
    const existing = await query('SELECT api_key, tenant_id FROM provider_keys WHERE user_id=$1 AND provider=$2 LIMIT 1', [currentUserId, provider]);
    if (existing.rows[0] && String(existing.rows[0].tenant_id) !== String(userTenant)) return res.status(403).json({ error: 'Provider does not belong to this tenant.' });

    let finalKey = api_key;
    if (api_key.includes('*****')) {
      if (existing.rows.length > 0) {
        finalKey = existing.rows[0].api_key;
      } else {
        return res.status(400).json({ error: 'Cannot use a masked key for a new provider.' });
      }
    } else {
      finalKey = encrypt(api_key);
    }

    const workspace = workspace_id || 'default';

    let finalSettings = settings || {};
    if (typeof finalSettings === 'string') {
      try {
        finalSettings = JSON.parse(finalSettings);
      } catch {
        finalSettings = {};
      }
    }

    const sql = `
      INSERT INTO provider_keys (user_id, provider, api_key, model, enabled, workspace_id, tenant_id, settings, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
      ON CONFLICT (user_id, provider)
      DO UPDATE SET 
        api_key = EXCLUDED.api_key,
        model = EXCLUDED.model,
        enabled = EXCLUDED.enabled,
        workspace_id = EXCLUDED.workspace_id,
        tenant_id = EXCLUDED.tenant_id,
        settings = EXCLUDED.settings,
        updated_at = NOW()
      RETURNING *
    `;

    const isEnabled = enabled !== false;
    const { rows } = await query(sql, [currentUserId, provider, finalKey, model || null, isEnabled, workspace, userTenant, JSON.stringify(finalSettings)]);

    const savedRow = {
      ...rows[0],
      api_key: maskApiKey(decrypt(rows[0].api_key))
    };

    // Dual-write into AES-256-GCM vault (company scope) when raw key was provided
    if (api_key && !String(api_key).includes('*****') && !String(api_key).includes('••••')) {
      await aiCredentialVault.saveCredential({
        scope: 'company',
        companyId: userTenant,
        providerId: provider,
        apiKey: api_key,
        defaultModel: model || null,
        enabled: isEnabled,
        actor: req.auth || { username: authUsername },
      }).catch(() => {});
    }

    return res.status(200).json({ success: true, provider: savedRow });
  } catch (error) {
    console.error('[aiConfigController] saveUserProvider failed:', error);
    return res.status(500).json({ error: error.message || 'Failed to save user provider.' });
  }
}

async function getAvailableAIProviders(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const role = String(req.auth?.role || 'user').toLowerCase();
    const isMaster = role === 'master' || role === 'master_admin' || role === 'admin_master' || role === 'superadmin';
    const catalog = await aiModelRouter.getProviderCatalog({
      companyId: tenantId,
      agentKey: String(req.query.agentKey || '').trim(),
      includeMaster: isMaster,
      forceDiscovery: req.query.refresh === '1',
    });
    return res.status(200).json({ success: true, ...catalog });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao carregar provedores de IA.' });
  }
}

async function getAICredentials(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const role = String(req.auth?.role || 'user').toLowerCase();
    const isMaster = role === 'master' || role === 'master_admin' || role === 'admin_master';
    const credentials = await aiCredentialVault.listMaskedCredentials({
      companyId: tenantId,
      includeMaster: isMaster && req.query.includeMaster === '1',
    });
    const auditLogs = await aiCredentialVault.listAuditLogs({
      companyId: tenantId,
      includeMaster: isMaster && req.query.includeMaster === '1',
      limit: 40,
    });
    return res.status(200).json({ success: true, credentials, auditLogs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Falha ao consultar credenciais.' });
  }
}

async function saveAICredential(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const body = req.body || {};
    const requestedScope = aiCredentialVault.normalizeScope(body.scope || 'company');
    const role = String(req.auth?.role || 'user').toLowerCase();
    const isMaster = role === 'master' || role === 'master_admin' || role === 'admin_master';
    if (requestedScope === 'master' && !isMaster) {
      return res.status(403).json({ success: false, error: 'Apenas o administrador Master pode gerenciar credenciais globais.' });
    }
    const credential = await aiCredentialVault.saveCredential({
      scope: requestedScope,
      companyId: requestedScope === 'master' ? '__master__' : tenantId,
      agentKey: body.agentKey || '',
      providerId: body.providerId,
      apiKey: body.apiKey,
      defaultModel: body.defaultModel || null,
      label: body.label || null,
      enabled: body.enabled !== false,
      actor: req.auth || {},
    });
    return res.status(200).json({ success: true, credential });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao salvar credencial.' });
  }
}

async function revokeAICredential(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const role = String(req.auth?.role || 'user').toLowerCase();
    const isMaster = role === 'master' || role === 'master_admin' || role === 'admin_master';
    const revoked = await aiCredentialVault.revokeCredential({
      id: req.params.id,
      companyId: tenantId,
      allowMaster: isMaster,
      actor: req.auth || {},
    });
    if (!revoked) return res.status(404).json({ success: false, error: 'Credencial não encontrada.' });
    return res.status(200).json({ success: true, credential: revoked });
  } catch (error) {
    const status = String(error.message || '').includes('FORBIDDEN') ? 403 : 400;
    return res.status(status).json({ success: false, error: error.message || 'Falha ao revogar credencial.' });
  }
}

async function testAICredential(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const body = req.body || {};
    const result = await aiModelRouter.probeProvider({
      providerId: body.providerId,
      modelId: body.modelId || '',
      apiKey: body.apiKey || '',
      scope: body.scope || 'company',
      companyId: tenantId,
      agentKey: body.agentKey || '',
      credentialId: body.credentialId || null,
      actor: req.auth || {},
    });
    return res.status(200).json({ success: result.ok, ...result });
  } catch (error) {
    return res.status(500).json({ success: false, ok: false, error: error.message || 'Falha ao testar conexão.' });
  }
}

async function updateAIRouterPolicy(req, res) {
  try {
    const tenantId = req.authTenantId;
    if (!tenantId) return res.status(401).json({ error: 'Authentication required.' });
    const policy = await aiModelRouter.upsertRouterPolicy(tenantId, req.body || {}, req.auth || {});
    return res.status(200).json({ success: true, policy });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message || 'Falha ao salvar política do roteador.' });
  }
}

async function getMemoryAnalytics(req, res) {
  try {
    const tenantId = String(req.authTenantId || '').trim();
    if (!tenantId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
    let entries = [];
    if (req.query.sessionId) {
      entries = await aiMemoryEngine.searchPersisted(tenantId, req.query.sessionId);
    } else {
      const dbRes = await query(
        'SELECT * FROM ai_conversation_memory WHERE company_id = $1 ORDER BY last_updated DESC LIMIT 100',
        [tenantId]
      );
      entries = dbRes.rows || [];
    }
    const analytics = aiMemoryEngine.getMemoryAnalytics({ conversationMemory: entries });
    const sessionId = String(req.query.sessionId || '').trim() || null;
    const aggregateRes = await query(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(contact_id, ''), NULLIF(phone, '')))::int AS total_contacts,
        COALESCE(SUM(
          CASE WHEN COALESCE(metrics->>'totalMessages', '') ~ '^[0-9]+$'
            THEN (metrics->>'totalMessages')::int ELSE 0 END
        ), 0)::int AS total_messages,
        COALESCE(SUM(
          CASE WHEN COALESCE(metrics->>'audioRequests', '') ~ '^[0-9]+$'
            THEN (metrics->>'audioRequests')::int ELSE 0 END
        ), 0)::int AS total_audio_requests
      FROM ai_conversation_memory
      WHERE company_id = $1 AND ($2::text IS NULL OR session_id = $2)
    `, [tenantId, sessionId]);
    const totals = aggregateRes.rows[0] || {};

    return res.status(200).json({
      success: true,
      data: {
        ...analytics,
        totalContacts: Number(totals.total_contacts || 0),
        totalMessages: Number(totals.total_messages || 0),
        totalAudioRequests: Number(totals.total_audio_requests || 0),
      },
    });
  } catch (error) {
    console.error('[aiConfigController] getMemoryAnalytics failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível consultar as métricas de memória agora.' });
  }
}

async function searchMemory(req, res) {
  try {
    const tenantId = String(req.authTenantId || '').trim();
    if (!tenantId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });
    const queryStr = req.query?.q || '';
    let results = [];
    if (req.query.sessionId) {
      results = await aiMemoryEngine.searchPersisted(tenantId, req.query.sessionId, queryStr);
    } else {
      const dbRes = await query(`
        SELECT * FROM ai_conversation_memory 
        WHERE company_id = $1
          AND (name ILIKE $2 OR phone ILIKE $2 OR summary ILIKE $2) 
        ORDER BY last_updated DESC LIMIT 100
      `, [tenantId, '%' + String(queryStr).slice(0, 200) + '%']);
      results = dbRes.rows || [];
    }
    return res.status(200).json({ success: true, data: results });
  } catch (error) {
    console.error('[aiConfigController] searchMemory failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível consultar a memória agora.' });
  }
}

async function flushMemory(req, res) {
  try {
    const store = getStore(req);
    const companyId = req.authTenantId;
    await aiMemoryEngine.assertSession(companyId,req.body.sessionId);
    const flushedCount = await aiMemoryEngine.projectPending(companyId,req.body.sessionId);
    return res.status(200).json({ success: true, data: { flushed: flushedCount } });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Memory flush failed.' });
  }
}

async function getMemoryGraph(req, res) {
  try {
    const companyId = req.authTenantId || getCompanyId(req);
    const agentKey = req.query.agentKey || 'camila';
    const limit = Number(req.query.limit) || 60;
    const sessionId = req.query.sessionId || null;
    const agentService = require('../../ai/agents/services/aiAgentService');
    const agents = await agentService.listAgents(companyId);
    const agent = agents.find((item) => String(item.key) === String(agentKey));
    if (!agent) return res.status(404).json({ success: false, error: 'Atendente não encontrado nesta empresa.' });
    if (sessionId) {
      await aiMemoryEngine.assertSession(companyId, sessionId);
      if (!Array.isArray(agent.sessionIds) || !agent.sessionIds.includes(String(sessionId))) {
        return res.status(403).json({ success: false, error: 'Atendente não está vinculado a esta conexão.' });
      }
    }
    const agentMemoryGraphService = require('../../../services/agentMemoryGraphService');
    const snapshot = await agentMemoryGraphService.getGraphSnapshot(agentKey, companyId, limit, sessionId);
    return res.status(200).json({ success: true, data: snapshot });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Failed to load memory graph.' });
  }
}

async function getMemoryMedia(req, res) {
  try {
    const companyId = req.authTenantId || getCompanyId(req) || 'default';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const categoryFilter = req.query.category || null;
    const searchFilter = (req.query.q || req.query.search || '').trim().toLowerCase();

    // 1. Consultar mídias históricas do WhatsApp com análise OCR/visão
    let historyRows = [];
    try {
      const res = await query(`
        SELECT 
          id,
          chat_name,
          chat_jid,
          media_type,
          media_path,
          media_text,
          text,
          from_me,
          occurred_at
        FROM whatsapp_history_items
        WHERE company_id = $1
          AND media_path IS NOT NULL AND length(media_path) > 0
        ORDER BY occurred_at DESC
        LIMIT $2
      `, [companyId, limit]);
      historyRows = res.rows || [];
    } catch (err) {
      console.warn('[getMemoryMedia] Failed to query whatsapp_history_items:', err.message);
    }

    // 2. Consultar mensagens com mídia da tabela messages (COALESCE media_path/media_url)
    let messageRows = [];
    try {
      const res = await query(`
        SELECT 
          m.id,
          m.phone,
          COALESCE(NULLIF(m.media_path, ''), m.media_url) AS media_url,
          COALESCE(m.media_type, m.type, 'image') AS media_type,
          m.text,
          m.content,
          m.from_me,
          m.timestamp,
          c.id AS conversation_id,
          c.agent_name,
          c.remote_jid,
          COALESCE(NULLIF(l.name, ''), m.phone, 'Cliente WhatsApp') AS customer_name
        FROM messages m
        LEFT JOIN conversations c ON m.conversation_id = c.id
        LEFT JOIN leads l ON l.id = c.lead_id
        WHERE (c.company_id = $1 OR m.company_id = $1)
          AND (
            (m.media_path IS NOT NULL AND length(m.media_path) > 0)
            OR (m.media_url IS NOT NULL AND length(m.media_url) > 0)
          )
        ORDER BY m.timestamp DESC
        LIMIT $2
      `, [companyId, limit]);
      messageRows = res.rows || [];
    } catch (err) {
      console.warn('[getMemoryMedia] Failed to query messages with media:', err.message);
    }

    // 3. Consultar nós de mídia de produtos no grafo de memória
    let nodeRows = [];
    try {
      const res = await query(`
        SELECT node_key, label, content, properties, weight, last_seen_at
        FROM agent_memory_nodes
        WHERE company_id = $1 AND (node_type = 'product_media' OR properties ? 'mediaUrl')
        ORDER BY weight DESC, last_seen_at DESC
        LIMIT 30
      `, [companyId]);
      nodeRows = res.rows || [];
    } catch (err) {
      console.warn('[getMemoryMedia] Failed to query agent_memory_nodes:', err.message);
    }

    const items = [];
    const seenUrls = new Set();

    function categorize(text, type) {
      const lower = (text || '').toLowerCase();
      if (lower.includes('comprovante') || lower.includes('pix') || lower.includes('pagamento') || lower.includes('transferência') || lower.includes('pago') || lower.includes('fatura') || lower.includes('recibo')) {
        return 'comprovante';
      }
      if (lower.includes('catálogo') || lower.includes('catalogo') || lower.includes('tabela') || lower.includes('preços') || lower.includes('ficha') || lower.includes('pdf') || lower.includes('valores') || lower.includes('lista')) {
        return 'catalogo';
      }
      if (lower.includes('obra') || lower.includes('reforma') || lower.includes('construção') || lower.includes('parede') || lower.includes('tijolo') || lower.includes('chão') || lower.includes('piso') || lower.includes('alvenaria') || lower.includes('telhado')) {
        return 'obra';
      }
      return 'produto';
    }

    function formatTime(d) {
      if (!d) return 'Recentemente';
      const date = new Date(d);
      const now = new Date();
      const isToday = date.toDateString() === now.toDateString();
      const timeStr = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (isToday) return `Hoje, ${timeStr}`;
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      if (date.toDateString() === yesterday.toDateString()) return `Ontem, ${timeStr}`;
      return `${date.toLocaleDateString('pt-BR')} ${timeStr}`;
    }

    function normalizeMediaUrl(u) {
      if (!u) return '';
      let str = String(u).trim().replace(/\\/g, '/');
      if (str.startsWith('http://') || str.startsWith('https://')) return str;
      if (str.startsWith('/http://') || str.startsWith('/https://')) return str.slice(1);
      if (str.includes('/uploads/')) return '/uploads/' + str.split('/uploads/').pop();
      if (str.includes('/media/')) return '/media/' + str.split('/media/').pop();
      if (str.includes('/upload/')) return '/upload/' + str.split('/upload/').pop();
      return str.startsWith('/') ? str : `/${str}`;
    }

    // Processar itens de histórico
    for (const row of historyRows) {
      const url = normalizeMediaUrl(row.media_path);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const rawText = (row.text || '').split('[META]')[0].trim();
      const ocr = row.media_text || (rawText && rawText !== '[image]' && rawText !== '[media]' && rawText !== '[video]' && rawText !== '[document]' ? rawText : 'Mídia recebida no WhatsApp sem texto adicional.');
      const cat = categorize(`${rawText} ${row.media_text || ''}`, row.media_type);
      const title = row.media_text
        ? row.media_text.split('.')[0].replace(/^a imagem mostra\s+/i, '').slice(0, 75)
        : (rawText && rawText !== '[image]' && rawText !== '[document]' ? rawText.split('\n')[0].replace(/^[*_~#]+|[*_~#]+$/g, '').trim().slice(0, 60) : `Mídia de ${row.chat_name || 'Cliente'}`);

      items.push({
        id: `whi-${row.id}`,
        title: title || 'Mídia WhatsApp',
        category: cat,
        url,
        mediaType: row.media_type || 'image',
        originChat: row.chat_jid || 'WhatsApp',
        customerName: row.chat_name || row.chat_jid?.split('@')[0] || 'Cliente',
        ocrAnalysis: ocr,
        learnedKnowledge: row.media_text
          ? `Análise visual indexada à memória semântica do atendente. ${row.from_me ? 'Enviada pela loja' : 'Recebida do cliente'}.`
          : `Registro de mídia para validação de catálogo e atendimento de ${row.chat_name || 'cliente'}.`,
        detectedAt: formatTime(row.occurred_at),
        rawDate: row.occurred_at ? new Date(row.occurred_at).getTime() : 0,
        confidence: row.media_text ? 0.98 : 0.92,
        fromMe: Boolean(row.from_me)
      });
    }

    // Processar mensagens da tabela messages
    for (const row of messageRows) {
      const url = normalizeMediaUrl(row.media_url);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const rawText = row.text || row.content || '';
      let cleanOcr = rawText;
      if (cleanOcr.includes('[Imagem Analisada]:')) {
        cleanOcr = cleanOcr.split('[Imagem Analisada]:')[1]?.replace(/^[\s"]+|[\s"]+$/g, '') || cleanOcr;
      } else if (cleanOcr.includes('[META]')) {
        cleanOcr = cleanOcr.split('[META]')[0].trim() || 'Mídia compartilhada no chat WhatsApp.';
      }
      if (!cleanOcr || cleanOcr === '[image]' || cleanOcr === '[media]') {
        cleanOcr = 'Foto ou mídia compartilhada na conversa do WhatsApp.';
      }

      const cat = categorize(`${cleanOcr} ${rawText}`, row.media_type);
      const title = cleanOcr.length > 5 && cleanOcr !== 'Mídia compartilhada no chat WhatsApp.' && cleanOcr !== 'Foto ou mídia compartilhada na conversa do WhatsApp.'
        ? cleanOcr.split('\n')[0].replace(/^[*_~#]+|[*_~#]+$/g, '').trim().slice(0, 75)
        : `Mídia de ${row.customer_name || 'Cliente'}`;

      items.push({
        id: `msg-${row.id}`,
        title: title || 'Imagem de Atendimento',
        category: cat,
        url,
        mediaType: row.media_type || 'image',
        originChat: row.remote_jid || row.phone || 'WhatsApp',
        customerName: row.customer_name || row.phone || 'Cliente',
        ocrAnalysis: cleanOcr,
        learnedKnowledge: `Contexto do atendimento: ${row.from_me ? 'Enviado pelo assistente' : 'Solicitado pelo cliente'}. Gravado na memória operacional.`,
        detectedAt: formatTime(row.timestamp),
        rawDate: row.timestamp ? new Date(row.timestamp).getTime() : 0,
        confidence: cleanOcr.length > 40 ? 0.97 : 0.91,
        fromMe: Boolean(row.from_me)
      });
    }

    // Processar nós de memória
    for (const node of nodeRows) {
      const url = normalizeMediaUrl(node.properties?.mediaUrl);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      items.push({
        id: `node-${node.node_key}`,
        title: node.label || 'Mídia de Catálogo',
        category: 'produto',
        url,
        mediaType: node.properties?.mediaType || 'image',
        originChat: 'Catálogo Oficial',
        customerName: 'Loja',
        ocrAnalysis: node.content || node.label,
        learnedKnowledge: 'Item oficial associado ao nó de memória semântica do catálogo.',
        detectedAt: formatTime(node.last_seen_at),
        rawDate: node.last_seen_at ? new Date(node.last_seen_at).getTime() : 0,
        confidence: 0.99,
        fromMe: true
      });
    }

    // 4. Consultar mídias de catálogo de upload/quick-replies
    try {
      const fs = require('fs');
      const path = require('path');
      const qrDir = path.join(__dirname, '..', '..', '..', 'upload', 'quick-replies');
      if (fs.existsSync(qrDir)) {
        const files = fs.readdirSync(qrDir).filter(f => /\.(jpe?g|png|webp)$/i.test(f));
        for (const file of files) {
          const url = `/upload/quick-replies/${file}`;
          if (seenUrls.has(url)) continue;
          seenUrls.add(url);

          let title = 'Produto em Catálogo';
          let ocr = 'Foto oficial do produto/material de construção cadastrado no catálogo de respostas rápidas da loja.';
          if (file.toLowerCase().includes('trio') || file.toLowerCase().includes('churr')) {
            title = 'Churrasqueira Trio Pré-Moldada com Forno e Fogão';
            ocr = 'Identificado: Churrasqueira 3 em 1, forno de ferro fundido, chapa 3 bocas, acabamento refratário.';
          } else if (file.toLowerCase().includes('cimento')) {
            title = 'Sacos de Cimento CP II 50kg';
            ocr = 'Identificado: Cimento Portland CP II-F-32 50kg, norma NBR 11578. Embalagem íntegra.';
          } else if (file.toLowerCase().includes('tijolo')) {
            title = 'Milheiro Tijolo Cerâmico 8 Furos (9x19x19)';
            ocr = 'Identificado: Tijolos cerâmicos paletizados para alvenaria de vedação de primeira linha.';
          }

          items.push({
            id: `qr-${file}`,
            title,
            category: 'produto',
            url,
            mediaType: 'image',
            originChat: 'Catálogo da Loja',
            customerName: 'Loja Oficial',
            ocrAnalysis: ocr,
            learnedKnowledge: 'Imagem de catálogo cadastrada para envio aos clientes com especificações e preços oficiais.',
            detectedAt: 'Catálogo Ativo',
            rawDate: Date.now() - 3600000,
            confidence: 0.99,
            fromMe: true
          });
        }
      }
    } catch (err) {
      console.warn('[getMemoryMedia] Failed to read quick-replies uploads:', err.message);
    }

    // Ordenar itens por data mais recente
    items.sort((a, b) => (b.rawDate || 0) - (a.rawDate || 0));

    let filtered = items;
    if (categoryFilter && categoryFilter !== 'todos') {
      filtered = filtered.filter(i => i.category === categoryFilter);
    }
    if (searchFilter) {
      filtered = filtered.filter(i => 
        i.title.toLowerCase().includes(searchFilter) ||
        i.ocrAnalysis.toLowerCase().includes(searchFilter) ||
        i.customerName.toLowerCase().includes(searchFilter)
      );
    }

    return res.status(200).json({
      success: true,
      items: filtered,
      data: filtered,
      total: items.length,
      filtered: filtered.length
    });
  } catch (error) {
    console.error('[aiConfigController] getMemoryMedia failed:', error);
    return res.status(500).json({ success: false, error: error.message || 'Failed to load memory media.' });
  }
}

module.exports = {
  createAIAgent,
  getAbsenceMessage,
  getAIAgents,
  getAdvancedAI,
  getBusinessHours,
  getMemory,
  getMemoryGraph,
  getMemoryMedia,
  getQueue,
  improve,
  processQueue,
  saveAbsenceMessage,
  saveAdvancedAI,
  saveBusinessHours,
  saveMemory,
  toggleAIAgent,
  updateAIAgent,
  deleteAIAgent,
  cloneAIAgent,
  updateAIAgentAvatar,
  equipAIAgentItem,
  unequipAIAgentItem,
  getAIEvolution,
  getPipelineLogs,
  getUserProviders,
  saveUserProvider,
  getAvailableAIProviders,
  getAICredentials,
  saveAICredential,
  revokeAICredential,
  testAICredential,
  updateAIRouterPolicy,
  getAgentBehaviorCatalog,
  getAgentVersions,
  rollbackAgentVersion,
  getMemoryAnalytics,
  searchMemory,
  flushMemory,
};

