const { selectRandomActiveAgent } = require('../engine/agentSelector');
const { getDelayMs } = require('../engine/delayEngine');
const { buildPersonalityPrompt } = require('../engine/personalityEngine');
const systemSettingsRepository = require('../../../data/repositories/systemSettingsRepository');
const path = require('path');
const fs = require('fs');

const DEFAULT_TENANT_ID = String(process.env.DEFAULT_COMPANY_ID || 'default').trim() || 'default';
const SETTINGS_PREFIX = 'ai_agents_config_v2';
const agentsByTenant = new Map();
const hydratedTenants = new Set();

function normalizeTenantId(tenantId) {
  return String(tenantId || DEFAULT_TENANT_ID).trim() || DEFAULT_TENANT_ID;
}

function settingsKey(tenantId) {
  return `${SETTINGS_PREFIX}:${normalizeTenantId(tenantId)}`;
}

function getTenantCache(tenantId) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  if (!agentsByTenant.has(normalizedTenantId)) {
    agentsByTenant.set(normalizedTenantId, []);
  }
  return agentsByTenant.get(normalizedTenantId);
}

function cloneAgents(agents = []) {
  return agents.map((agent) => ({
    ...agent,
    delayProfile: {
      maxMs: Number(agent?.delayProfile?.maxMs) || 25000,
      minMs: Number(agent?.delayProfile?.minMs) || 12000,
    },
    typingDelayProfile: {
      maxMs: Number(agent?.typingDelayProfile?.maxMs) || 14000,
      minMs: Number(agent?.typingDelayProfile?.minMs) || 6000,
    },
  }));
}

function normalizeAgent(agent = {}) {
  const key = String(agent.key || agent.name || `agent-${Date.now()}`)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');

  return {
    active: agent.active !== false,
    delayProfile: {
      maxMs: Math.max(Number(agent?.delayProfile?.maxMs) || 25000, Number(agent?.delayProfile?.minMs) || 12000),
      minMs: Math.max(0, Number(agent?.delayProfile?.minMs) || 12000),
    },
    typingDelayProfile: {
      maxMs: Math.max(Number(agent?.typingDelayProfile?.maxMs) || 14000, Number(agent?.typingDelayProfile?.minMs) || 6000),
      minMs: Math.max(0, Number(agent?.typingDelayProfile?.minMs) || 6000),
    },
    key,
    sessionIds: Array.isArray(agent.sessionIds) ? [...new Set(agent.sessionIds.map(String))] : [],
    storeId: String(agent.storeId || agent.store_id || '').trim() || null,
    inheritStoreProfile: agent.inheritStoreProfile !== false,
    storeOverrides: typeof agent.storeOverrides === 'object' && agent.storeOverrides !== null ? agent.storeOverrides : {},
    promptTemplate: typeof agent.promptTemplate === 'object' && agent.promptTemplate !== null
      ? { id: String(agent.promptTemplate.id || ''), versionId: String(agent.promptTemplate.versionId || ''), version: Number(agent.promptTemplate.version) || null }
      : null,
    segment: String(agent.segment || '').slice(0,200),
    serviceType: String(agent.serviceType || '').slice(0,200),
    name: String(agent.name || key).trim(),
    role: String(agent.role || agent.function || agent.sector || 'Vendas').trim(),
    status: agent.active === false ? 'paused' : String(agent.status || 'active').trim() || 'active',
    personality: String(agent.personality || agent.prompt || 'Atendente da loja.').trim(),
    personalityType: String(agent.personalityType || agent.tone || 'comercial').trim(),
    personalityTraits: typeof agent.personalityTraits === 'object' && agent.personalityTraits !== null
      ? agent.personalityTraits
      : { empathy: 85, proactivity: 80, formality: 50, objectivity: 80 },
    responsibilities: Array.isArray(agent.responsibilities)
      ? agent.responsibilities
      : (agent.responsibilities ? [String(agent.responsibilities)] : ['Atender clientes', 'Vender', 'Tirar dúvidas']),
    channels: Array.isArray(agent.channels) && agent.channels.length > 0
      ? agent.channels
      : ['whatsapp'],
    knowledgeSources: Array.isArray(agent.knowledgeSources)
      ? agent.knowledgeSources
      : ['products', 'policies', 'faq'],
    permissions: Array.isArray(agent.permissions)
      ? agent.permissions
      : ['reply_messages', 'send_quotes', 'view_catalog'],
    character: typeof agent.character === 'object' && agent.character !== null
      ? agent.character
      : { gender: 'female', outfit: 'business', theme: 'emerald' },
    appearance: typeof agent.appearance === 'object' && agent.appearance !== null
      ? {
          avatar: String(agent.appearance.avatar || agent.avatar || '').trim(),
          character: String(agent.appearance.character || (agent.character?.gender === 'male' ? 'male_attendant' : 'female_attendant')).trim(),
          outfit: String(agent.appearance.outfit || agent.character?.outfit || 'business').trim(),
          accessories: Array.isArray(agent.appearance.accessories) ? agent.appearance.accessories : [],
          environment: String(agent.appearance.environment || (key === 'zaibot' ? 'platform_hq' : 'office_sales')).trim(),
          animation: String(agent.appearance.animation || 'idle_friendly').trim(),
          theme: String(agent.appearance.theme || agent.character?.theme || (key === 'zaibot' ? 'amber' : 'emerald')).trim(),
        }
      : {
          avatar: String(agent.avatar || '').trim(),
          character: key === 'zaibot' ? 'mascot_robot' : (agent.character?.gender === 'male' || (agent.name && ['joao', 'joão', 'carlos'].includes(String(agent.name).toLowerCase())) ? 'male_attendant' : 'female_attendant'),
          outfit: agent.character?.outfit || (key === 'zaibot' ? 'pilot_suit' : agent.role === 'Suporte' ? 'tech_uniform' : 'business'),
          accessories: [],
          environment: key === 'zaibot' ? 'platform_hq' : 'office_sales',
          animation: 'idle_friendly',
          theme: agent.character?.theme || (key === 'zaibot' ? 'amber' : 'emerald'),
        },
    avatarConfig: typeof agent.avatarConfig === 'object' && agent.avatarConfig !== null
      ? agent.avatarConfig
      : null,
    personalityVisual: typeof agent.personalityVisual === 'object' && agent.personalityVisual !== null
      ? agent.personalityVisual
      : {
          posture: 'energetic',
          expression: 'friendly_smile',
          preferredObject: 'tablet',
          animationStyle: 'smooth',
        },
    recentActivity: Array.isArray(agent.recentActivity)
      ? agent.recentActivity
      : [],
    stats: typeof agent.stats === 'object' && agent.stats !== null
      ? agent.stats
      : {},
    isPlatformAssistant: Boolean(agent.isPlatformAssistant || key === 'zaibot'),
    personalityPreset: (() => {
      const { resolvePersonalityId } = require('../engine/agentBehaviorCompiler');
      return resolvePersonalityId(agent.personalityPreset || agent.personality_preset, agent.tone, agent.personalityType);
    })(),
    responseStyle: String(agent.responseStyle || agent.response_style || 'balanced').trim(),
    tone: String(agent.tone || 'acolhedor').trim(),
    objective: (() => {
      const { resolveObjectiveId } = require('../engine/agentBehaviorCompiler');
      return resolveObjectiveId(agent.objective);
    })(),
    ...(String(agent.objective || '').trim().length > 64 || agent.customObjective
      ? { customObjective: String(agent.customObjective || agent.objective || '').trim() }
      : {}),
    temperature: typeof agent.temperature === 'number'
      ? agent.temperature
      : (isNaN(Number(agent.temperature)) ? 0.7 : Number(agent.temperature)),
    maxTokens: Math.max(64, Number(agent.maxTokens || agent.max_tokens) || 600),
    providerId: String(agent.providerId || agent.provider || agent.aiProvider || agent.ai_provider || 'zai').trim().toLowerCase(),
    provider: String(agent.providerId || agent.provider || agent.aiProvider || agent.ai_provider || 'zai').trim().toLowerCase(),
    modelId: String(agent.modelId || agent.model || agent.aiModel || agent.ai_model || 'auto').trim(),
    model: String(agent.modelId || agent.model || agent.aiModel || agent.ai_model || 'auto').trim(),
    routingMode: String(agent.routingMode || agent.routing_mode || 'AUTO').trim().toUpperCase(),
    whatsappConnectionId: String(agent.whatsappConnectionId || agent.whatsapp_connection_id || (Array.isArray(agent.sessionIds) && agent.sessionIds[0]) || '').trim() || null,
    systemPromptVersion: Math.max(1, Number(agent.systemPromptVersion || agent.system_prompt_version) || 1),
    knowledgeConfiguration: typeof (agent.knowledgeConfiguration || agent.knowledge_configuration) === 'object' && (agent.knowledgeConfiguration || agent.knowledge_configuration) !== null
      ? (agent.knowledgeConfiguration || agent.knowledge_configuration)
      : { inheritStoreKnowledge: agent.inheritStoreProfile !== false, sharedCompanyScopes: ['commercial_rules', 'products', 'pricing_conditions'] },
    enabledFeatures: typeof (agent.enabledFeatures || agent.enabled_features) === 'object' && (agent.enabledFeatures || agent.enabled_features) !== null
      ? (agent.enabledFeatures || agent.enabled_features)
      : { autoReply: agent.active !== false, mediaReplies: true, followUp: agent.followUp?.active !== false, memoryEvolution: true },
    updatedBy: String(agent.updatedBy || agent.updated_by || '').trim() || null,
    updatedAt: agent.updatedAt || new Date().toISOString(),
    sector: String(agent.sector || agent.role || '').trim(),
    avatar: String(agent.avatar || '').trim(),
    hours: String(agent.hours || '').trim(),
    rules: String(agent.rules || '').trim(),
    memory: String(agent.memory || '').trim(),
    company: String(agent.company || '').trim(),
    companyDescription: String(agent.companyDescription || '').trim(),
    products: String(agent.products || '').trim(),
    services: String(agent.services || '').trim(),
    faq: String(agent.faq || '').trim(),
    policies: String(agent.policies || '').trim(),
    escalationPhone: String(agent.escalationPhone || '').trim(),
    escalationWhatsapp: String(agent.escalationWhatsapp || '').trim(),
    escalationActive: Boolean(agent.escalationActive ?? false),
    escalationMode: Number(agent.escalationMode ?? 1),
    escalationTriggers: Array.isArray(agent.escalationTriggers) ? agent.escalationTriggers : [],
    voiceEnabled: Boolean(agent.voiceEnabled ?? false),
    voiceRule: String(agent.voiceRule || 'always').trim(),
    voiceId: String(agent.voiceId || '').trim(),
    voiceProvider: String(agent.voiceProvider || 'default').trim(),
    voiceGender: String(agent.voiceGender || 'female').trim(),
    maxWords: typeof agent.maxWords === 'number'
      ? agent.maxWords
      : (isNaN(Number(agent.maxWords)) ? 0 : Number(agent.maxWords)),
    followUp: agent.followUp ? {
      active: Boolean(agent.followUp.active ?? true),
      aiGenerated: Boolean(agent.followUp.aiGenerated ?? true),
      respectBusinessHours: Boolean(agent.followUp.respectBusinessHours ?? true),
      count: Number(agent.followUp.count || 3),
      checkMin: Number(agent.followUp.checkMin || 300),
      intervalHours: Number(agent.followUp.intervalHours || 8),
      prompt: String(agent.followUp.prompt || '').trim()
    } : {
      active: true,
      aiGenerated: true,
      respectBusinessHours: true,
      count: 3,
      checkMin: 300,
      intervalHours: 8,
      prompt: ""
    },
    mediaAi: agent.mediaAi ? {
      enabled: Boolean(agent.mediaAi.enabled ?? false),
      items: Array.isArray(agent.mediaAi.items) ? agent.mediaAi.items : []
    } : {
      enabled: false,
      items: []
    }
  };
}

function getAgentsSync(tenantId = DEFAULT_TENANT_ID) {
  return cloneAgents(getTenantCache(tenantId));
}

function getActiveAgentsSync(tenantId = DEFAULT_TENANT_ID) {
  return getAgentsSync(tenantId).filter((agent) => agent.active !== false);
}

function getActiveStoreAgentsSync(tenantId = DEFAULT_TENANT_ID) {
  return getAgentsSync(tenantId).filter(
    (agent) =>
      agent.active !== false &&
      !agent.isPlatformAssistant &&
      String(agent.key || '').toLowerCase() !== 'zaibot' &&
      String(agent.name || '').toLowerCase() !== 'zaibot'
  );
}

function findByNameSync(name = '', tenantId = DEFAULT_TENANT_ID) {
  const normalizedName = String(name || '').trim().toLowerCase();
  if (!normalizedName) return null;

  return (
    getAgentsSync(tenantId).find((agent) => String(agent.name || '').toLowerCase() === normalizedName) ||
    getAgentsSync(tenantId).find((agent) => String(agent.key || '').toLowerCase() === normalizedName) ||
    null
  );
}

function pickRandomAgentSync(tenantId = DEFAULT_TENANT_ID) {
  const storeAgents = getActiveStoreAgentsSync(tenantId);
  return selectRandomActiveAgent(storeAgents.length > 0 ? storeAgents : getActiveAgentsSync(tenantId)) || null;
}

function getDelayForAgentMs(agent, tenantId = DEFAULT_TENANT_ID) {
  return getDelayMs(agent || pickRandomAgentSync(tenantId) || {
    delayProfile: { minMs: 12000, maxMs: 25000 },
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

async function persistAgents(tenantId) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  await systemSettingsRepository.setSetting(
    settingsKey(normalizedTenantId),
    JSON.stringify(getTenantCache(normalizedTenantId)),
  );
}

async function hydrateFromSettings(tenantId = DEFAULT_TENANT_ID) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  if (hydratedTenants.has(normalizedTenantId)) return getAgentsSync(normalizedTenantId);

  try {
    const row = await systemSettingsRepository.getSetting(settingsKey(normalizedTenantId));
    let parsed = [];
    let shouldPersist = false;

    if (row?.value) {
      parsed = JSON.parse(row.value);
    } else {
      // Fallback 1: try to load v1 config
      const v1Key = `ai_agents_config_v1:${normalizedTenantId}`;
      const v1Row = await systemSettingsRepository.getSetting(v1Key);
      if (v1Row?.value) {
        console.log(`[AI AGENT SERVICE] Found v1 agents config. Migrating to v2 for tenant: ${normalizedTenantId}`);
        parsed = JSON.parse(v1Row.value);
        shouldPersist = true;
      } else if (normalizedTenantId === DEFAULT_TENANT_ID && process.env.SEED_DEFAULT_CAMILA === 'true') {
        // Seed Camila only when explicitly requested via SEED_DEFAULT_CAMILA=true on initial empty bootstrap
        console.log(`[AI AGENT SERVICE] No database agents config found. Seeding primary store attendant for tenant: ${normalizedTenantId}`);
        const defaultAgents = [];
        try {
          const camilaObj = require('../agents/camilaAgent');
          if (camilaObj && camilaObj.name) {
            defaultAgents.push(camilaObj);
          }
        } catch (fsErr) {
          console.error('[AI AGENT SERVICE] Failed to load camilaAgent from disk:', fsErr.message);
        }
        
        parsed = defaultAgents;
        shouldPersist = true;
      } else {
        parsed = [];
      }
    }

    const normalizedAgents = Array.isArray(parsed) ? parsed.map((agent) => normalizeAgent(agent)) : [];
    
    // Ensure native ZAIBOT (System Assistant) is available for default tenant; never force-inject Camila if already configured
    if (normalizedTenantId === DEFAULT_TENANT_ID) {
      const hasZaibot = normalizedAgents.some((a) => (a.key || '').toLowerCase() === 'zaibot');
      if (!hasZaibot) {
        try {
          const zaibotObj = require('../agents/zaibotAgent');
          if (zaibotObj) {
            normalizedAgents.unshift(normalizeAgent(zaibotObj));
            shouldPersist = true;
          }
        } catch (_) {}
      }

      if (process.env.SEED_DEFAULT_CAMILA === 'true' && !row?.value) {
        const hasCamila = normalizedAgents.some((a) => (a.key || '').toLowerCase() === 'camila');
        if (!hasCamila) {
          try {
            const camilaObj = require('../agents/camilaAgent');
            if (camilaObj) {
              normalizedAgents.push(normalizeAgent(camilaObj));
              shouldPersist = true;
            }
          } catch (_) {}
        }
      }
    }

    agentsByTenant.set(normalizedTenantId, normalizedAgents);
    
    if (shouldPersist && normalizedAgents.length > 0) {
      await persistAgents(normalizedTenantId);
    }
  } catch (error) {
    agentsByTenant.set(normalizedTenantId, []);
    console.warn(`[AI AGENT SERVICE][tenant=${normalizedTenantId}] failed to hydrate agents:`, error.message || error);
  } finally {
    hydratedTenants.add(normalizedTenantId);
  }

  return getAgentsSync(normalizedTenantId);
}

async function listAgents(tenantId = DEFAULT_TENANT_ID) {
  await hydrateFromSettings(tenantId);
  return getAgentsSync(tenantId);
}

async function mutateAgents(companyId, change, reason, options = {}) {
  if (!companyId) throw new Error('Empresa obrigatória.');
  const { pool } = require('../../../infrastructure/config/database');
  const actorName = String(options.actorName || options.actor?.username || options.actor?.name || 'system').slice(0, 120);
  const changeScope = String(options.changeScope || reason || 'configuration').slice(0, 32);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [settingsKey(companyId)]);
    const row = (await client.query('SELECT value FROM system_settings WHERE key=$1 FOR UPDATE', [settingsKey(companyId)])).rows[0];
    const all = row?.value ? JSON.parse(row.value) : [];
    const result = await change(all, client);
    await client.query(`INSERT INTO system_settings(key,value,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`, [settingsKey(companyId), JSON.stringify(all)]);
    if (reason && result) {
      const targetSessions = Array.isArray(result.sessionIds) && result.sessionIds.length > 0 ? result.sessionIds : ['__global__'];
      const verNum = Math.max(1, Number(result.systemPromptVersion) || 1);
      for (const sessionId of targetSessions) {
        await client.query(
          `INSERT INTO ai_agent_versions(company_id, session_id, agent_key, snapshot, reason, version_number, change_scope, created_by)
           VALUES($1, $2, $3, $4, $5, $6, $7, $8)`,
          [companyId, sessionId, result.key, JSON.stringify(result), reason, verNum, changeScope, actorName]
        );
      }
    }
    await client.query('COMMIT');
    resetCache(companyId);
    try {
      const aiSvc = require('../../../../services/ai.service');
      if (typeof aiSvc.clearResponseCache === 'function') aiSvc.clearResponseCache();
    } catch (_) {}
    try {
      const localBrain = require('../../../../services/aiLocalBrainService');
      if (typeof localBrain.clearCache === 'function') localBrain.clearCache(companyId);
    } catch (_) {}
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
async function createAgent(payload = {}, tenantId, options = {}) {
  const sessionIds = Array.isArray(payload.sessionIds) ? payload.sessionIds : [];
  if (payload.active !== false && sessionIds.length === 0) {
    throw new Error('Selecione pelo menos um WhatsApp antes de ativar o atendente.');
  }
  if (sessionIds.length > 0) {
    await validateSessions(tenantId, sessionIds);
  }
  const actorName = String(options.actor?.username || options.actor?.name || payload.updatedBy || 'system');
  const next = normalizeAgent({ ...payload, sessionIds, active: payload.active !== false, updatedBy: actorName, systemPromptVersion: 1 });
  return mutateAgents(tenantId, async (all, client) => {
    if (all.some(a => a.key === next.key)) throw new Error('Atendente já existe.');
    for (const sessionId of next.sessionIds || []) await preserveSessionOwnership(all, next, sessionId, tenantId, client);
    all.push(next);
    await require('../../../data/repositories/attendantRepository').syncAgent(tenantId, next, null, client);
    return next;
  }, 'configuration', { actor: options.actor, actorName, changeScope: 'creation' });
}
async function updateAgent(agentKey, payload = {}, tenantId, options = {}) {
  const actorName = String(options.actor?.username || options.actor?.name || payload.updatedBy || 'system');
  return mutateAgents(tenantId, async (all, client) => {
    const index = all.findIndex(a => a.key === agentKey); if (index < 0) throw new Error('Atendente não encontrado.');
    const previous = all[index];
    const nextVersion = (Number(previous.systemPromptVersion) || 1) + (options.bumpVersion === false ? 0 : 1);
    const next = normalizeAgent({
      ...previous,
      ...payload,
      key: agentKey,
      systemPromptVersion: nextVersion,
      updatedBy: actorName,
      updatedAt: new Date().toISOString(),
    });
    if (payload.sessionIds !== undefined) {
      if (Array.isArray(next.sessionIds) && next.sessionIds.length > 0) {
        await validateSessions(tenantId, next.sessionIds, client);
      }
      for (const sessionId of all[index].sessionIds || []) {
        if (!next.sessionIds.includes(sessionId)) await preserveSessionOwnership(all, null, sessionId, tenantId, client, false);
      }
      for (const sessionId of next.sessionIds) await preserveSessionOwnership(all, next, sessionId, tenantId, client);
    }
    all[index] = next;
    await require('../../../data/repositories/attendantRepository').syncAgent(tenantId, next, previous, client);
    return next;
  }, options.reason || 'configuration', { actor: options.actor, actorName, changeScope: options.changeScope || 'configuration' });
}
async function syncSessionAutomationState(companyId, sessionId, isActive) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const cleanSessionId = String(sessionId || '').trim();
  if (!cleanSessionId) return;

  const paused = !Boolean(isActive);
  try {
    const sessionRepository = require('../../../data/repositories/sessionRepository');
    await sessionRepository.setAutomationPaused(cleanSessionId, normalizedTenantId, paused);
  } catch (err) {
    console.warn(`[aiAgentService] Failed to persist session automation_paused=${paused} for ${cleanSessionId}:`, err?.message || err);
  }

  try {
    const sessionManager = require('../../../../services/sessionManager');
    const liveSession = typeof sessionManager.getSession === 'function' ? sessionManager.getSession(cleanSessionId) : null;
    if (liveSession) {
      liveSession.automationPaused = paused;
      if (isActive) {
        liveSession.systemConnected = true;
      }
      if (typeof sessionManager.setSession === 'function') {
        sessionManager.setSession(cleanSessionId, liveSession);
      }
    }
    if (isActive && typeof sessionManager.setSessionSystemConnection === 'function') {
      sessionManager.setSessionSystemConnection(cleanSessionId, true);
    }
  } catch (err) {
    console.warn(`[aiAgentService] Failed to update live session ${cleanSessionId} automation state:`, err?.message || err);
  }
}

async function resolveActiveAgentForSession(companyId, sessionId) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const cleanSessionId = String(sessionId || 'main').trim() || 'main';
  const agents = await listAgents(normalizedTenantId).catch(() => []);
  const isHumanSalesAgent = (agent) =>
    agent &&
    !agent.isPlatformAssistant &&
    String(agent.key || '').toLowerCase() !== 'zaibot' &&
    String(agent.name || '').toLowerCase() !== 'zaibot';

  try {
    const { query } = require('../../../infrastructure/config/database');
    const assignmentRes = await query(
      `SELECT da.key AS attendant_key, ca.ai_active
       FROM connection_attendant_assignments ca
       JOIN digital_attendants da ON da.id = ca.attendant_id AND da.company_id = ca.company_id
       WHERE ca.company_id = $1 AND ca.session_id = $2
       ORDER BY ca.is_primary DESC, ca.updated_at DESC
       LIMIT 1`,
      [normalizedTenantId, cleanSessionId]
    );
    const assigned = assignmentRes.rows[0];
    if (assigned?.attendant_key) {
      const matched = agents.find((a) => String(a.key || '').toLowerCase() === String(assigned.attendant_key).toLowerCase());
      if (isHumanSalesAgent(matched)) {
        return {
          ...matched,
          active: assigned.ai_active !== false && matched.active !== false,
        };
      }
    }
  } catch (_) {}

  const sessionScoped = agents.find(
    (a) => isHumanSalesAgent(a) && a.active !== false && Array.isArray(a.sessionIds) && a.sessionIds.includes(cleanSessionId)
  );
  if (sessionScoped) return sessionScoped;

  const camila = agents.find((a) => isHumanSalesAgent(a) && String(a.key || '').toLowerCase() === 'camila' && a.active !== false);
  if (camila) return camila;

  return agents.find((a) => isHumanSalesAgent(a) && a.active !== false) || null;
}

async function setAgentActive(agentKey, active, tenantId) {
  const isActive = Boolean(active);
  const normalizedTenantId = normalizeTenantId(tenantId);

  const updatedAgent = await mutateAgents(normalizedTenantId, async (all, client) => {
    const index = all.findIndex(a => a.key === agentKey);
    if (index < 0) throw new Error('Atendente não encontrado.');
    const previous = all[index];

    const next = normalizeAgent({
      ...all[index],
      active: isActive,
      status: isActive ? 'active' : 'paused',
      sessionIds: all[index].sessionIds,
      key: agentKey,
    });
    all[index] = next;
    await require('../../../data/repositories/attendantRepository').syncAgent(normalizedTenantId, next, previous, client);
    await client.query(
      `UPDATE connection_attendant_assignments
       SET ai_active = $3, updated_at = NOW()
       WHERE company_id = $1
         AND attendant_id = (SELECT id FROM digital_attendants WHERE company_id = $1 AND key = $2 LIMIT 1)`,
      [normalizedTenantId, agentKey, isActive]
    );
    return next;
  }, 'status_toggle');

  if (isActive) {
    const { getAIEnabled, setAIEnabled } = require('../../../infrastructure/config/aiToggle');
    const globalEnabled = await getAIEnabled(normalizedTenantId).catch(() => true);
    if (!globalEnabled) {
      await setAIEnabled(true, normalizedTenantId).catch(() => {});
    }
    try {
      const { query } = require('../../../infrastructure/config/database');
      const assignedRows = await query(
        `SELECT DISTINCT ca.session_id
         FROM connection_attendant_assignments ca
         JOIN digital_attendants da ON da.id = ca.attendant_id AND da.company_id = ca.company_id
         WHERE ca.company_id = $1 AND da.key = $2 AND ca.is_primary = true`,
        [normalizedTenantId, agentKey]
      );
      const targetSessions = new Set([
        ...(Array.isArray(updatedAgent?.sessionIds) ? updatedAgent.sessionIds : []),
        ...(assignedRows.rows || []).map((r) => r.session_id),
      ]);
      for (const sid of targetSessions) {
        if (sid) {
          await syncSessionAutomationState(normalizedTenantId, sid, true);
        }
      }
    } catch (_) {}
  }

  const io = global.io;
  if (io) {
    io.emit('ai_agent:updated', { agent: updatedAgent, tenantId: normalizedTenantId });
    io.emit('agent:status', { agentKey, active: isActive, status: isActive ? 'active' : 'paused' });
  }

  return updatedAgent;
}

async function setAgentConnectionActive(companyId, sessionId, active) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const cleanSessionId = String(sessionId || '').trim();
  if (!cleanSessionId) throw new Error('Conexão WhatsApp obrigatória.');
  const isActive = Boolean(active);

  const { query } = require('../../../infrastructure/config/database');
  const updated = (await query(
    `UPDATE connection_attendant_assignments ca
     SET ai_active = $3, updated_at = NOW()
     FROM digital_attendants da
     WHERE ca.company_id = $1
       AND ca.session_id = $2
       AND ca.is_primary = true
       AND da.company_id = ca.company_id
       AND da.id = ca.attendant_id
     RETURNING ca.session_id, ca.ai_active, da.key AS attendant_key`,
    [normalizedTenantId, cleanSessionId, isActive]
  )).rows[0];

  if (!updated) {
    throw new Error('Este WhatsApp não tem atendente responsável.');
  }

  if (isActive) {
    const { getAIEnabled, setAIEnabled } = require('../../../infrastructure/config/aiToggle');
    const globalEnabled = await getAIEnabled(normalizedTenantId).catch(() => true);
    if (!globalEnabled) {
      await setAIEnabled(true, normalizedTenantId).catch(() => {});
    }
  }
  await syncSessionAutomationState(normalizedTenantId, cleanSessionId, isActive);

  const io = global.io;
  if (io) {
    io.emit('ai_agent:connection_status', {
      tenantId: normalizedTenantId,
      sessionId: cleanSessionId,
      active: isActive,
      attendantKey: updated.attendant_key,
    });
  }

  return {
    success: true,
    sessionId: cleanSessionId,
    active: isActive,
    attendantKey: updated.attendant_key,
  };
}

async function cloneStoreAndProducts(client, normalizedTenantId, sourceStoreId, suffixLabel) {
  const crypto = require('crypto');
  const srcStore = (await client.query(
    `SELECT * FROM ai_stores WHERE company_id = $1 AND id = $2 LIMIT 1`,
    [normalizedTenantId, sourceStoreId]
  )).rows[0];
  if (!srcStore) return null;

  const newStoreId = `store_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const cleanSuffix = String(suffixLabel || '').trim() || newStoreId;
  const newStoreName = `${srcStore.name} – ${cleanSuffix}`.slice(0, 120);

  await client.query(
    `INSERT INTO ai_stores (
       company_id, id, name, segment, address, phone, website, business_hours,
       policies, catalog_summary, knowledge, theme_color, attendant_name, attendant_role,
       attendant_config, settings
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb)`,
    [
      normalizedTenantId,
      newStoreId,
      newStoreName,
      srcStore.segment || '',
      srcStore.address || '',
      srcStore.phone || '',
      srcStore.website || '',
      srcStore.business_hours || '',
      srcStore.policies || '',
      srcStore.catalog_summary || '',
      srcStore.knowledge || '',
      srcStore.theme_color || '#10b981',
      srcStore.attendant_name || '',
      srcStore.attendant_role || 'Assistente de Vendas',
      JSON.stringify(srcStore.attendant_config || {}),
      JSON.stringify(srcStore.settings || {}),
    ]
  );

  const srcProducts = (await client.query(
    `SELECT * FROM products WHERE company_id = $1 AND store_id = $2`,
    [normalizedTenantId, sourceStoreId]
  )).rows;

  for (const prod of srcProducts) {
    const newProdId = `prod_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const cols = Object.keys(prod).filter((c) => !['id', 'created_at', 'updated_at'].includes(c));
    const colNames = ['id', ...cols, 'created_at', 'updated_at'];
    const placeholders = ['$1', ...cols.map((_, idx) => `$${idx + 2}`), 'NOW()', 'NOW()'];
    const values = [
      newProdId,
      ...cols.map((c) => (c === 'store_id' ? newStoreId : c === 'company_id' ? normalizedTenantId : prod[c])),
    ];
    await client.query(
      `INSERT INTO products (${colNames.join(', ')}) VALUES (${placeholders.join(', ')})`,
      values
    );
  }

  return newStoreId;
}

async function applyAgentTemplateToSession(companyId, sourceKey, targetSessionId, { copyStore = true, actor = {} } = {}) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const cleanSourceKey = String(sourceKey || '').trim().toLowerCase();
  const cleanTargetSession = String(targetSessionId || '').trim();
  if (!cleanSourceKey) throw new Error('Atendente molde obrigatório.');
  if (!cleanTargetSession) throw new Error('Conexão WhatsApp de destino obrigatória.');

  let resolvedStoreId = null;
  const clonedAgent = await mutateAgents(normalizedTenantId, async (agents, client) => {
    await require('../../../../services/aiMemoryEngine').assertSession(normalizedTenantId, cleanTargetSession, client);
    const source = agents.find((a) => String(a.key || '').toLowerCase() === cleanSourceKey);
    if (!source) throw new Error('Atendente molde não encontrado.');

    const targetSessRow = (await client.query(
      `SELECT session_name FROM sessions WHERE company_id = $1 AND session_id = $2 LIMIT 1`,
      [normalizedTenantId, cleanTargetSession]
    )).rows[0];
    const targetSessionLabel = String(targetSessRow?.session_name || cleanTargetSession).trim();

    const targetProfile = (await client.query(
      `SELECT store_id FROM session_ai_profiles WHERE company_id = $1 AND session_id = $2 LIMIT 1`,
      [normalizedTenantId, cleanTargetSession]
    )).rows[0];
    resolvedStoreId = targetProfile?.store_id || null;

    if (copyStore) {
      let sourceStoreId = null;
      const sourcePrimarySession = Array.isArray(source.sessionIds) && source.sessionIds[0] ? source.sessionIds[0] : null;
      if (sourcePrimarySession) {
        const srcProf = (await client.query(
          `SELECT store_id FROM session_ai_profiles WHERE company_id = $1 AND session_id = $2 LIMIT 1`,
          [normalizedTenantId, sourcePrimarySession]
        )).rows[0];
        sourceStoreId = srcProf?.store_id || null;
      }
      sourceStoreId = sourceStoreId || source.storeId || null;

      if (sourceStoreId) {
        const clonedStoreId = await cloneStoreAndProducts(client, normalizedTenantId, sourceStoreId, targetSessionLabel);
        if (clonedStoreId) resolvedStoreId = clonedStoreId;
      }
    }

    const crypto = require('crypto');
    const actorName = String(actor?.username || actor?.name || 'system').slice(0, 120);
    const nextKey = crypto.randomUUID();
    const cloned = normalizeAgent({
      ...source,
      key: nextKey,
      name: `${source.name} – ${targetSessionLabel}`.slice(0, 100),
      sessionIds: [cleanTargetSession],
      storeId: resolvedStoreId,
      active: true,
      status: 'active',
      isPlatformAssistant: false,
      systemPromptVersion: 1,
      updatedBy: actorName,
    });

    await preserveSessionOwnership(agents, cloned, cleanTargetSession, normalizedTenantId, client, true);
    if (resolvedStoreId) {
      await client.query(
        `INSERT INTO session_ai_profiles (company_id, session_id, store_id, segment, service_type, evolution_mode)
         VALUES ($1, $2, $3, $4, $5, 'limited')
         ON CONFLICT (company_id, session_id) DO UPDATE SET store_id = EXCLUDED.store_id`,
        [normalizedTenantId, cleanTargetSession, resolvedStoreId, cloned.segment || '', cloned.role || '']
      );
    }

    agents.push(cloned);
    const attendantRepo = require('../../../data/repositories/attendantRepository');
    const attendant = await attendantRepo.upsertAttendant(normalizedTenantId, {
      ...cloned,
      avatar_url: cloned.avatar,
      avatar_config: cloned.avatarConfig,
    }, client);
    if (resolvedStoreId) {
      await attendantRepo.assignToStore(normalizedTenantId, resolvedStoreId, attendant.id, false, client);
    }
    await attendantRepo.assignToConnection(normalizedTenantId, cleanTargetSession, attendant.id, resolvedStoreId, true, client);
    await client.query(
      `UPDATE connection_attendant_assignments
       SET ai_active = true, updated_at = NOW()
       WHERE company_id = $1 AND session_id = $2 AND attendant_id = $3`,
      [normalizedTenantId, cleanTargetSession, attendant.id]
    );

    return cloned;
  }, 'template_clone', { actor });

  const { getAIEnabled, setAIEnabled } = require('../../../infrastructure/config/aiToggle');
  const globalEnabled = await getAIEnabled(normalizedTenantId).catch(() => true);
  if (!globalEnabled) {
    await setAIEnabled(true, normalizedTenantId).catch(() => {});
  }
  await syncSessionAutomationState(normalizedTenantId, cleanTargetSession, true);

  const io = global.io;
  if (io) {
    io.emit('ai_agent:updated', { agent: clonedAgent, tenantId: normalizedTenantId });
    io.emit('ai_agent:connection_status', {
      tenantId: normalizedTenantId,
      sessionId: cleanTargetSession,
      active: true,
      attendantKey: clonedAgent.key,
    });
  }

  return { success: true, agent: clonedAgent, storeId: resolvedStoreId };
}
async function deleteAgent(agentKey,tenantId){
  return mutateAgents(tenantId,async(all,client)=>{
    const index=all.findIndex(agent=>agent.key===agentKey);if(index<0)throw new Error('Atendente não encontrado.');
    const removed = all[index];
    for(const sessionId of removed.sessionIds || []) await preserveSessionOwnership(all,null,sessionId,tenantId,client,false);
    await require('../../../data/repositories/attendantRepository').deleteAttendant(tenantId, agentKey, client);
    return all.splice(index,1)[0];
  },'deleted');
}
async function cloneAgent(agentKey,tenantId){
  return mutateAgents(tenantId,all=>{const original=all.find(a=>a.key===agentKey);if(!original)throw new Error('Atendente não encontrado.');const next=normalizeAgent({...original,key:require('crypto').randomUUID(),name:original.name+' (Cópia)',active:false,sessionIds:[]});all.push(next);return next;},'configuration');
}

function resetCache(tenantId) {
  if (tenantId) {
    const normalizedTenantId = normalizeTenantId(tenantId);
    hydratedTenants.delete(normalizedTenantId);
    agentsByTenant.delete(normalizedTenantId);
    return;
  }
  hydratedTenants.clear();
  agentsByTenant.clear();
}

// Atomically publish a reviewed history draft with its audit snapshot. No live
// cache mutation happens until the database transaction has committed.
async function publishHistoryCandidate({ companyId, sessionId, draftId, reviewedBy, expectedRevision }) {
  if (!companyId || !reviewedBy) throw new Error('Revisão autenticada obrigatória.');
  const { pool } = require('../../../infrastructure/config/database');
  await hydrateFromSettings(companyId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [settingsKey(companyId)]);
    const draft = (await client.query(`SELECT * FROM ai_history_drafts WHERE id=$1 AND company_id=$2 AND session_id=$3 FOR UPDATE`, [draftId, companyId, sessionId])).rows[0];
    if (!draft || draft.status !== 'draft') throw new Error('Rascunho não disponível para publicação.');
    if (require('../../../data/repositories/historyRepository').draftRevision(draft.candidate) !== expectedRevision) {
      const error = new Error('O rascunho mudou. Revise a versão atual antes de publicar.'); error.status = 409; throw error;
    }
    const setting = (await client.query('SELECT value FROM system_settings WHERE key=$1 FOR UPDATE', [settingsKey(companyId)])).rows[0];
    const agents = setting?.value ? JSON.parse(setting.value) : [];
    const index = agents.findIndex(a => a.key === draft.target_agent_key);
    if (draft.target_agent_key && index < 0) throw new Error('Atendente de destino não existe mais.');
    const previous = index < 0 ? null : agents[index];
    const key = previous?.key || `history-${draft.id}`;
    const candidate = draft.candidate;
    const profile = (await client.query("SELECT segment,service_type FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2",[companyId,sessionId])).rows[0] || {};
    const next = normalizeAgent({ ...(previous || { followUp: { active: false } }), key,
      sessionIds: [...new Set([...(previous?.sessionIds || []),sessionId])], segment: candidate.segment || profile.segment, serviceType: candidate.serviceType || profile.service_type,
      name: candidate.name, personality: candidate.personality, rules: candidate.rules,
      responseStyle: candidate.responseStyle, tone: candidate.tone, active: previous ? previous.active : true });
    if (index < 0) agents.push(next); else agents[index] = next;
    await client.query(`INSERT INTO system_settings(key,value,updated_at) VALUES($1,$2,NOW())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`, [settingsKey(companyId), JSON.stringify(agents)]);
    await client.query(`UPDATE ai_history_drafts SET status='published',previous_agent=$4,reviewed_by=$5,published_agent_key=$6,updated_at=NOW()
      WHERE id=$1 AND company_id=$2 AND session_id=$3`, [draft.id, companyId, sessionId, previous ? JSON.stringify(previous) : null, reviewedBy, key]);
    for (const assignedSession of next.sessionIds) await client.query(`INSERT INTO ai_agent_versions(company_id,session_id,agent_key,snapshot,evidence,reason) VALUES($1,$2,$3,$4,$5,'history_publication')`,[companyId,assignedSession,key,JSON.stringify(next),JSON.stringify(candidate.evidenceIds || [])]);
    await client.query('COMMIT');
    resetCache(companyId);
    await hydrateFromSettings(companyId);
    return next;
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}


async function validateSessions(companyId,sessionIds,client) {
  if (!Array.isArray(sessionIds)) throw new Error('Sessões inválidas.');
  if (sessionIds.length === 0) return;
  if (sessionIds.length > 50) throw new Error('Limite de WhatsApp excedido.');
  const memory = require('../../../../services/aiMemoryEngine');
  for (const sessionId of sessionIds) {
    try {
      await memory.assertSession(companyId,sessionId,client);
    } catch (err) {
      const { pool } = require('../../../infrastructure/config/database');
      const db = client || pool;
      const countRes = await db.query('SELECT COUNT(*)::int AS count FROM sessions WHERE company_id = $1', [companyId]).catch(() => ({ rows: [{ count: 0 }] }));
      if (Number(countRes.rows[0]?.count || 0) === 0) {
        await db.query(
          `INSERT INTO sessions (company_id, session_id, session_name, status, connected, created_at, updated_at)
           VALUES ($1, $2, $2, 'disconnected', false, NOW(), NOW())
           ON CONFLICT (session_id) DO NOTHING`,
          [companyId, sessionId]
        ).catch(() => {});
        await memory.assertSession(companyId,sessionId,client);
      } else {
        throw err;
      }
    }
  }
}
async function getStoreKnowledge(companyId, storeId) {
  if (!storeId) return '';
  const { query } = require('../../../infrastructure/config/database');
  const store = (await query('SELECT * FROM ai_stores WHERE company_id = $1 AND id = $2', [companyId, storeId])).rows[0];
  if (!store) return '';
  const parts = [`\n=== IDENTIDADE E CONHECIMENTO DA LOJA (${store.name}) ===`];
  if (store.phone) parts.push(`Telefone/WhatsApp Oficial da Loja: ${store.phone}`);
  if (store.website) parts.push(`Site Oficial: ${store.website}`);
  if (store.business_hours) parts.push(`Horário de Atendimento: ${store.business_hours}`);
  if (store.policies) parts.push(`Políticas Oficiais (Trocas/Garantia/Frete/Pagamento): ${store.policies}`);
  if (store.catalog_summary) parts.push(`Catálogo & Produtos Principais:\n${store.catalog_summary}`);
  if (store.knowledge) parts.push(`Instruções e Base de Conhecimento Específica:\n${store.knowledge}`);
  return '\n' + parts.join('\n');
}

async function sessionKnowledge(companyId, sessionId) {
  const { query } = require('../../../infrastructure/config/database');
  const profile = (await query('SELECT store_id FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2', [companyId, sessionId])).rows[0];
  // An existing profile is authoritative, including an explicitly cleared store.
  const legacyStoreIds = [...new Set(getAgentsSync(companyId)
    .filter(agent => agent.sessionIds?.includes(sessionId) && agent.storeId).map(agent => agent.storeId))];
  const storeId = profile ? profile.store_id
    : legacyStoreIds.length === 1 ? legacyStoreIds[0] : null;
  return getStoreKnowledge(companyId, storeId);
}

async function preserveSessionOwnership(agents, target, sessionId, normalizedTenantId, client, replaceOwner = true) {
    const profile = (await client.query('SELECT store_id FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2', [normalizedTenantId, sessionId])).rows[0];
    const previousOwners = agents.filter(agent => agent.sessionIds?.includes(sessionId));
    const previousStoreIds = [...new Set(previousOwners.map(agent => agent.storeId).filter(Boolean))];
    const legacyStoreOwner = previousOwners.length === 1 ? previousOwners[0] : previousOwners.length ? null : target;
    const legacyStoreId = previousOwners.length
      ? previousStoreIds.length === 1 ? previousStoreIds[0] : null
      : target?.storeId || null;
    if (!profile && (previousOwners.length || legacyStoreId)) {
      if (legacyStoreId) {
        const store = (await client.query('SELECT id FROM ai_stores WHERE company_id=$1 AND id=$2', [normalizedTenantId, legacyStoreId])).rows[0];
        if (!store) throw new Error('Loja não encontrada.');
      }
      // Initialize legacy links once; changing attendants never replaces the WhatsApp store.
      // Conflicting legacy stores require explicit commercial configuration, never list order.
      await client.query(`
          INSERT INTO session_ai_profiles (company_id, session_id, store_id, segment, service_type, evolution_mode)
          VALUES ($1, $2, $3, $4, $5, 'limited')
          ON CONFLICT (company_id, session_id) DO NOTHING
        `, [normalizedTenantId, sessionId, legacyStoreId, legacyStoreOwner?.segment || '', legacyStoreOwner?.role || '']);
    }

    if (!replaceOwner) return;
    // Regra Principal: 1 Número = 1 Atendente Principal
    for (const agent of agents) {
      if (Array.isArray(agent.sessionIds) && agent.key !== target?.key && agent.sessionIds.includes(sessionId)) {
        agent.sessionIds = agent.sessionIds.filter(id => id !== sessionId);
        if (!agent.sessionIds.length) {
          agent.active = false;
          agent.status = 'paused';
        }
      }
    }
}

async function assignAgentToSession({ companyId, agentKey, sessionId }) {
  const normalizedTenantId = String(companyId || '').trim();
  if (!normalizedTenantId) throw new Error('Empresa obrigatória.');
  const assignedAgent = await mutateAgents(normalizedTenantId, async (agents, client) => {
    await require('../../../../services/aiMemoryEngine').assertSession(normalizedTenantId, sessionId, client);
    const target = agentKey ? agents.find(agent => agent.key === agentKey) : null;
    if (agentKey && !target) throw new Error('Atendente não encontrado.');

    await preserveSessionOwnership(agents, target, sessionId, normalizedTenantId, client);
    if (target) target.sessionIds = [...new Set([...(target.sessionIds || []), sessionId])];
    const attendantRepo = require('../../../data/repositories/attendantRepository');
    if (target) {
      const attendant = await attendantRepo.upsertAttendant(normalizedTenantId, {
        ...target,
        avatar_url: target.avatar,
        avatar_config: target.avatarConfig,
      }, client);
      const profile = (await client.query(
        'SELECT store_id FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2',
        [normalizedTenantId, sessionId]
      )).rows[0];
      const storeId = profile?.store_id || target.storeId || null;
      if (storeId) await attendantRepo.assignToStore(normalizedTenantId, storeId, attendant.id, false, client);
      await attendantRepo.assignToConnection(normalizedTenantId, sessionId, attendant.id, storeId, true, client);
    } else {
      await attendantRepo.removeSessionAssignments(normalizedTenantId, sessionId, client);
    }
    return target;
  }, 'connection_assignment');

  return { success: true, assignedAgent, sessionId };
}
function validateStyle(value) {
  const result={};
  if (['professional','friendly','neutral'].includes(value?.tone)) result.tone=value.tone;
  if (['short_natural','elaborate'].includes(value?.responseStyle)) result.responseStyle=value.responseStyle;
  return result;
}
function inferValidatedLowRiskTone(samples) {
  const byConversation = new Map();
  for (const sample of samples || []) {
    const conversationId = String(sample?.conversation_id || '').trim();
    const correction = String(sample?.human_correction_text || '').toLowerCase();
    if (!conversationId || !correction) continue;

    let tone = null;
    if (/\b(?:mais simp[aá]tic[oa]|mais amig[aá]vel|tom amig[aá]vel|mais acolhedor[oa])\b/.test(correction)) tone = 'friendly';
    else if (/\b(?:mais profissional|tom profissional|mais formal|tom formal)\b/.test(correction)) tone = 'professional';
    else if (/\b(?:mais neutr[oa]|tom neutro|sem emojis?)\b/.test(correction)) tone = 'neutral';
    if (tone) byConversation.set(conversationId, { tone, eventId: sample.id });
  }

  const evidence = [...byConversation.entries()];
  if (evidence.length < 3) return null;
  const tones = new Set(evidence.map(([, item]) => item.tone));
  if (tones.size !== 1) return null;
  return {
    tone: evidence[0][1].tone,
    conversationCount: evidence.length,
    eventIds: evidence.map(([, item]) => item.eventId),
  };
}
async function withSessionStyle(agent,companyId,sessionId) {
  const {query}=require('../../../infrastructure/config/database');
  const row=(await query('SELECT style FROM ai_session_agent_styles WHERE company_id=$1 AND session_id=$2 AND agent_key=$3',[companyId,sessionId,agent.key])).rows[0];
  return {...agent,...validateStyle(row?.style)};
}
async function restoreSessionStyle(companyId,sessionId,agentKey,versionId) {
  await validateSessions(companyId,[sessionId]);
  const {pool}=require('../../../infrastructure/config/database');
  const version=(await pool.query('SELECT snapshot FROM ai_agent_versions WHERE company_id=$1 AND session_id=$2 AND agent_key=$3 AND id=$4',[companyId,sessionId,agentKey,versionId])).rows[0];
  if(!version) throw new Error('Versão não encontrada.');
  if(version.snapshot.name) {
    const rawSessions = Array.isArray(version.snapshot.sessionIds) && version.snapshot.sessionIds.length > 0
      ? version.snapshot.sessionIds
      : [sessionId];
    const existing = (await pool.query('SELECT session_id FROM sessions WHERE company_id=$1 AND session_id=ANY($2::text[])',[companyId,rawSessions])).rows.map(r=>r.session_id);
    const validSessions = existing.length > 0 ? existing : [sessionId];
    await validateSessions(companyId,validSessions);
    return mutateAgents(companyId,async (all,client)=>{
      await client.query("UPDATE session_ai_profiles SET evolution_mode='paused' WHERE company_id=$1 AND session_id=ANY($2::text[])",[companyId,validSessions]);
      await client.query("DELETE FROM ai_session_agent_styles WHERE company_id=$1 AND agent_key=$2",[companyId,agentKey]);
      const index=all.findIndex(a=>a.key===agentKey);if(index<0)throw new Error('Atendente não encontrado.');
      const previous = all[index];
      all[index]=normalizeAgent({...version.snapshot,key:agentKey,sessionIds:validSessions});
      await require('../../../data/repositories/attendantRepository').syncAgent(companyId, all[index], previous, client);
      return all[index];
    },'configuration_restore');
  }
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const scope=[companyId,sessionId,agentKey];
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify(scope)]);
    const row=(await c.query('SELECT snapshot FROM ai_agent_versions WHERE company_id=$1 AND session_id=$2 AND agent_key=$3 AND id=$4',[...scope,versionId])).rows[0];
    if(!row) throw new Error('Versão não encontrada.');
    const style=validateStyle(row.snapshot);
    await c.query(`INSERT INTO ai_session_agent_styles(company_id,session_id,agent_key,style) VALUES($1,$2,$3,$4)
      ON CONFLICT(company_id,session_id,agent_key) DO UPDATE SET style=EXCLUDED.style`,[...scope,JSON.stringify(style)]);
    await c.query(`INSERT INTO ai_agent_versions(company_id,session_id,agent_key,snapshot,reason) VALUES($1,$2,$3,$4,'restore')`,[...scope,JSON.stringify(style)]);
    await c.query(`UPDATE session_ai_profiles SET evolution_mode='paused' WHERE company_id=$1 AND session_id=$2`,[companyId,sessionId]);
    await c.query('COMMIT'); return style;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
// Derive only bounded length/style from explicitly human messages. No generated rules are executable.
async function evolveSessionStyles() {
  const {pool}=require('../../../infrastructure/config/database');
  const profiles=(await pool.query(`SELECT p.company_id,p.session_id FROM session_ai_profiles p
    JOIN sessions s ON s.company_id=p.company_id AND s.session_id=p.session_id WHERE p.evolution_mode='limited'`)).rows;
  for(const profile of profiles) {
    const agents=(await listAgents(profile.company_id)).filter(a=>a.active && (!a.sessionIds?.length || a.sessionIds.includes(profile.session_id)));
    for(const agent of agents) {
      const c=await pool.connect();const scope=[profile.company_id,profile.session_id,agent.key];
      try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify(scope)]);
        const enabled=(await c.query(`SELECT evolution_mode FROM session_ai_profiles WHERE company_id=$1 AND session_id=$2 FOR UPDATE`,scope.slice(0,2))).rows[0];
        if(enabled?.evolution_mode!=='limited'){await c.query('COMMIT');continue;}
        const rows=(await c.query(`SELECT DISTINCT ON (conversation_id) id,conversation_id,human_correction_text
          FROM ai_experience_events
          WHERE company_id=$1 AND metadata->>'sessionId'=$2 AND LOWER(metadata->>'agentKey')=LOWER($3)
            AND feedback_rating='corrected' AND feedback_category='tone'
            AND COALESCE(human_correction_text,'')<>''
          ORDER BY conversation_id,id DESC
          LIMIT 500`,scope.slice(0,3))).rows;
        const evidence=inferValidatedLowRiskTone(rows);
        const previous=(await c.query('SELECT * FROM ai_session_agent_styles WHERE company_id=$1 AND session_id=$2 AND agent_key=$3',scope)).rows[0];
        if(!evidence || validateStyle(previous?.style).tone===evidence.tone){await c.query('COMMIT');continue;}
        const style={...validateStyle(previous?.style),tone:evidence.tone};
        if(!previous) await c.query(`INSERT INTO ai_agent_versions(company_id,session_id,agent_key,snapshot,reason) VALUES($1,$2,$3,$4,'baseline')`,[...scope,JSON.stringify(validateStyle(agent))]);
        await c.query(`INSERT INTO ai_session_agent_styles(company_id,session_id,agent_key,style,observed_count) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(company_id,session_id,agent_key) DO UPDATE SET style=EXCLUDED.style,observed_count=EXCLUDED.observed_count`,[...scope,JSON.stringify(style),evidence.conversationCount]);
        await c.query(`INSERT INTO ai_agent_versions(company_id,session_id,agent_key,snapshot,evidence,reason)
          VALUES($1,$2,$3,$4,$5,'automatic_style')`,[
          ...scope,
          JSON.stringify(style),
          JSON.stringify({ distinctConversations: evidence.conversationCount, experienceEventIds: evidence.eventIds }),
        ]);
        await c.query('COMMIT');
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    }
  }
}

async function updateAgentAvatar(tenantId, key, avatarConfigOrPayload, personalityVisualParam, options = {}) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  const agents = await listAgents(normalizedTenantId);
  const normalizedKey = String(key || '').trim().toLowerCase();
  const existing = agents.find(a => a.key === normalizedKey);
  if (!existing) {
    throw new Error(`Agente "${key}" não encontrado.`);
  }

  const isPayload = avatarConfigOrPayload && typeof avatarConfigOrPayload === 'object' && ('avatarConfig' in avatarConfigOrPayload || 'avatar' in avatarConfigOrPayload);
  const avatarConfig = isPayload ? (avatarConfigOrPayload.avatarConfig || {}) : (avatarConfigOrPayload || {});
  const personalityVisual = isPayload ? (avatarConfigOrPayload.personalityVisual || personalityVisualParam) : personalityVisualParam;
  const newAvatar = isPayload && avatarConfigOrPayload.avatar ? avatarConfigOrPayload.avatar : (avatarConfig.catalogSpriteId ? `/assets/avatar_factory/catalog/${avatarConfig.catalogSpriteId}_clean.png` : existing.avatar);
  const appearance = isPayload ? avatarConfigOrPayload.appearance : undefined;
  const character = isPayload ? avatarConfigOrPayload.character : undefined;

  const mergedAvatarConfig = {
    ...(existing.avatarConfig || {}),
    ...avatarConfig,
    ...(avatarConfig?.version || existing.avatarConfig?.version ? { version: Math.max(2, Number(avatarConfig?.version || existing.avatarConfig?.version || 2)) } : {}),
  };

  const updatedAgent = {
    ...existing,
    avatar: newAvatar || existing.avatar,
    avatarConfig: mergedAvatarConfig,
    personalityVisual: personalityVisual ? {
      ...(existing.personalityVisual || {}),
      ...personalityVisual,
    } : existing.personalityVisual,
    appearance: {
      ...(existing.appearance || {}),
      ...(appearance || {}),
      outfit: mergedAvatarConfig.upperBody || mergedAvatarConfig.outfit || mergedAvatarConfig.clothing || existing.appearance?.outfit,
      hair: mergedAvatarConfig.hair || existing.appearance?.hair,
      face: mergedAvatarConfig.face || existing.appearance?.face,
      style: mergedAvatarConfig.style || existing.appearance?.style,
    },
    character: {
      ...(existing.character || {}),
      ...(character || {}),
      clothingStyle: mergedAvatarConfig.upperBody || mergedAvatarConfig.outfit || mergedAvatarConfig.clothing || existing.character?.clothingStyle,
    },
  };

  const result = await updateAgent(key, updatedAgent, normalizedTenantId, {
    actor: options.actor,
    reason: 'avatar_update',
    changeScope: 'avatar',
    bumpVersion: false,
  });

  const attendantRepo = require('../../../data/repositories/attendantRepository');
  await attendantRepo.upsertAttendant(normalizedTenantId, {
    key: normalizedKey,
    name: updatedAgent.name,
    role: updatedAgent.role,
    avatar_url: updatedAgent.avatar,
    avatar_config: updatedAgent.avatarConfig,
    appearance: updatedAgent.appearance,
    character: updatedAgent.character,
    settings: { personalityVisual: updatedAgent.personalityVisual },
  });

  return result;
}

async function listAgentVersions(companyId, agentKey, limit = 30, sessionId = null) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const normalizedKey = String(agentKey || '').trim().toLowerCase();
  const { query } = require('../../../infrastructure/config/database');
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const normalizedSessionId = sessionId ? String(sessionId).trim() : null;
  if (normalizedSessionId) {
    const res = await query(
      `SELECT id, company_id, session_id, agent_key, reason, version_number, change_scope, created_by, created_at, evidence,
              jsonb_build_object(
                'name', snapshot->>'name',
                'personalityPreset', snapshot->>'personalityPreset',
                'objective', snapshot->>'objective',
                'tone', snapshot->>'tone',
                'responseStyle', snapshot->>'responseStyle',
                'temperature', snapshot->>'temperature',
                'maxTokens', snapshot->>'maxTokens',
                'providerId', COALESCE(snapshot->>'providerId', snapshot->>'provider'),
                'modelId', COALESCE(snapshot->>'modelId', snapshot->>'model'),
                'routingMode', snapshot->>'routingMode'
              ) AS summary
       FROM ai_agent_versions
       WHERE company_id = $1 AND agent_key = $2 AND session_id = $3
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [normalizedTenantId, normalizedKey, normalizedSessionId, safeLimit]
    );
    return res.rows || [];
  }

  // Deduplicate versions persisted across multiple assigned WhatsApp sessions in the same save
  const res = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (COALESCE(version_number::text, id::text), COALESCE(reason, ''))
              id, company_id, session_id, agent_key, reason, version_number, change_scope, created_by, created_at, evidence,
              jsonb_build_object(
                'name', snapshot->>'name',
                'personalityPreset', snapshot->>'personalityPreset',
                'objective', snapshot->>'objective',
                'tone', snapshot->>'tone',
                'responseStyle', snapshot->>'responseStyle',
                'temperature', snapshot->>'temperature',
                'maxTokens', snapshot->>'maxTokens',
                'providerId', COALESCE(snapshot->>'providerId', snapshot->>'provider'),
                'modelId', COALESCE(snapshot->>'modelId', snapshot->>'model'),
                'routingMode', snapshot->>'routingMode'
              ) AS summary
       FROM ai_agent_versions
       WHERE company_id = $1 AND agent_key = $2
       ORDER BY COALESCE(version_number::text, id::text), COALESCE(reason, ''), id DESC
     ) deduped
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [normalizedTenantId, normalizedKey, safeLimit]
  );
  return res.rows || [];
}

async function restoreAgentVersion(companyId, agentKey, versionId, actor = {}) {
  const normalizedTenantId = normalizeTenantId(companyId);
  const normalizedKey = String(agentKey || '').trim().toLowerCase();
  const { query } = require('../../../infrastructure/config/database');
  const res = await query(
    `SELECT * FROM ai_agent_versions WHERE company_id = $1 AND agent_key = $2 AND id = $3 LIMIT 1`,
    [normalizedTenantId, normalizedKey, Number(versionId)]
  );
  const row = res.rows[0];
  if (!row || !row.snapshot) {
    throw new Error('Versão do atendente não encontrada.');
  }
  const snap = row.snapshot;
  const restoredPayload = snap.name
    ? {
        ...snap,
        key: normalizedKey,
      }
    : validateStyle(snap);

  return updateAgent(normalizedKey, restoredPayload, normalizedTenantId, {
    actor,
    reason: 'configuration_restore',
    changeScope: 'rollback',
  });
}

async function equipAgentItem(tenantId, key, slot, item) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  const agents = await listAgents(normalizedTenantId);
  const normalizedKey = String(key || '').trim().toLowerCase();
  const existing = agents.find(a => a.key === normalizedKey);
  if (!existing) {
    throw new Error(`Agente "${key}" não encontrado.`);
  }

  const currentAvatar = existing.avatarConfig || {};
  const currentAccessories = { ...(currentAvatar.accessories || {}) };
  if (slot) {
    currentAccessories[slot] = item;
  }

  const updatedAvatar = {
    ...currentAvatar,
    accessories: currentAccessories,
    [slot]: item,
  };

  return updateAgentAvatar(normalizedTenantId, key, updatedAvatar);
}

async function unequipAgentItem(tenantId, key, slot) {
  const normalizedTenantId = normalizeTenantId(tenantId);
  const agents = await listAgents(normalizedTenantId);
  const normalizedKey = String(key || '').trim().toLowerCase();
  const existing = agents.find(a => a.key === normalizedKey);
  if (!existing) {
    throw new Error(`Agente "${key}" não encontrado.`);
  }

  const currentAvatar = existing.avatarConfig || {};
  const currentAccessories = { ...(currentAvatar.accessories || {}) };
  if (slot) {
    delete currentAccessories[slot];
  }

  const updatedAvatar = {
    ...currentAvatar,
    accessories: currentAccessories,
    [slot]: 'none',
  };

  return updateAgentAvatar(normalizedTenantId, key, updatedAvatar);
}

const serviceExports = {
  validateSessions, sessionKnowledge, getStoreKnowledge, assignAgentToSession, validateStyle, inferValidatedLowRiskTone, withSessionStyle, restoreSessionStyle, evolveSessionStyles,
  buildPersonalityPrompt,
  cloneAgent,
  createAgent,
  deleteAgent,
  findByNameSync,
  getActiveAgentsSync,
  getAgentsSync,
  getDelayForAgentMs,
  hydrateFromSettings,
  listAgents,
  pickRandomAgentSync,
  publishHistoryCandidate,
  resetCache,
  updateAgentAvatar,
  equipAgentItem,
  unequipAgentItem,
  setAgentActive,
  setAgentConnectionActive,
  applyAgentTemplateToSession,
  updateAgent,
  listAgentVersions,
  restoreAgentVersion,
  resolveActiveAgentForSession,
  syncSessionAutomationState,
  wait,
};
serviceExports.aiAgentService = serviceExports;

module.exports = serviceExports;
