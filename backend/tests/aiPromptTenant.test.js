const test = require('node:test');
const assert = require('node:assert/strict');

function loadService({ providers = {}, agents = {}, knowledge = {}, stores = {}, responseText = 'Resposta verificada.', failKeys = [], modelList = [{ id: 'local-model' }], modelListError } = {}) {
  const originals = new Map();
  const replace = (name, exports) => {
    const path = require.resolve(name);
    originals.set(path, require.cache[path]);
    require.cache[path] = { exports };
  };
  const queries = [];
  const requests = [];
  const sessions = [];
  const knowledgeReads = [];
  const events = [];
  replace('../src/infrastructure/config/database', { query: async (sql, params) => {
    queries.push({ sql, params });
    if (/provider_keys/.test(sql)) {
      assert.match(sql, /tenant_id\s*=\s*\$1/);
      const provider = providers[params[0]];
      const requestedProviders = Array.isArray(params[1]) ? params[1] : [params[1]];
      return { rows: provider && (!params[1] || requestedProviders.includes(provider.provider)) ? [provider] : [] };
    }
    if (/session_ai_profiles/.test(sql)) return { rows: stores[params[0]]?.store_id ? [{ store_id: stores[params[0]].store_id }] : [] };
    if (/ai_stores/.test(sql)) {
      const tenantStore = stores[params[0]];
      return { rows: tenantStore && (!params[1] || params[1] === tenantStore.id) ? [tenantStore] : [] };
    }
    return { rows: [] };
  } });
  const modelRequests = [];
  replace('axios', {
    get: async (url, config) => {
      modelRequests.push({ url, config });
      if (url.includes('viacep.com.br')) return { data: { uf: 'SP' } };
      if (modelListError) {
        const error = new Error('Provider unavailable');
        error.response = { status: modelListError };
        throw error;
      }
      return { data: { data: modelList } };
    },
    post: async (url, data, config) => {
      requests.push({ url, data, config });
      const key = config.headers.Authorization || config.headers['x-api-key'];
      if (failKeys.some(item => key.includes(item))) throw new Error('Provider unavailable');
      return { data: { choices: [{ message: { content: responseText } }], usage: { total_tokens: 4 } } };
    },
  });
  replace('../services/aiLogService', { saveLogEntry: async () => {} });
  replace('../src/infrastructure/config/promptManager', { getActivePrompt: () => '' });
  replace('../src/ai/agents/services/aiAgentService', {
    listAgents: async companyId => agents[companyId] || [],
    getAgentsSync: companyId => agents[companyId] || [],
    getActiveAgentsSync: companyId => agents[companyId] || [],
    withSessionStyle: async agent => agent,
    sessionKnowledge: async (companyId, sessionId) => {
      knowledgeReads.push({ companyId, sessionId });
      return knowledge[`${companyId}:${sessionId}`] || '';
    },
  });
  replace('../services/aiMemoryEngine', {
    assertSession: async (companyId, sessionId) => { sessions.push({ companyId, sessionId }); },
    projectPending: async () => {},
  });
  replace('../services/agentMemoryGraphService', { recallRelevantMemory: async () => ({ prompt: '', memories: [] }), learnFromInteraction: async () => {} });
  replace('../services/aiLocalBrainService', { queryLocalBrain: async () => null, autoLearn: async () => {} });
  replace('../services/conversationMemoryEngine', { getConversationMemory: async () => null });
  replace('../services/quickReplyCapability', { findBestMatchForContext: async () => null });
  replace('../src/ai/evolutionary/orchestrator', { buildEvolutionaryPrompt: async () => null });
  replace('../src/ai/evolutionary/experienceEngine', { recordExperienceEvent: async () => {} });
  replace('../services/sync', { syncEngine: { dispatch: (...args) => { events.push(args); } } });
  const servicePath = require.resolve('../services/ai.service');
  const originalService = require.cache[servicePath];
  delete require.cache[servicePath];
  return {
    service: require(servicePath), queries, requests, modelRequests, sessions, knowledgeReads, events,
    restore() {
      for (const [path, original] of originals) {
        if (original) require.cache[path] = original;
        else delete require.cache[path];
      }
      if (originalService) require.cache[servicePath] = originalService;
      else delete require.cache[servicePath];
    },
  };
}

const globalStore = {
  databaseEnabled: true,
  activeCompanyId: 'tenant-other',
  conversationSummary: 'GLOBAL_MEMORY_SHOULD_NOT_APPEAR',
  quickReplies: [{ id: 'global', text: 'GLOBAL_QUICK_REPLY_SHOULD_NOT_APPEAR' }],
  aiConfig: {
    businessHours: { open: 'GLOBAL_OPEN', close: 'GLOBAL_CLOSE' },
    advancedAISettings: { providers: [{ id: 'openai', active: true, apiKey: 'global-secret', model: 'global-model' }] },
  },
};
const ownAgent = { key: 'camila', name: 'Camila', active: true, personality: 'PERSONALIDADE_SALVA', sessionIds: ['main'], storeId: 'store-1' };
const ownProvider = { provider: 'openai', api_key: 'tenant-a-key', model: 'tenant-model', enabled: true };

test('local provider model sync uses the tenant credential and configured gateway URL', async () => {
  const previous = {
    baseUrl: process.env.VPS_AI_BASE_URL,
    apiKey: process.env.VPS_AI_API_KEY,
    fallbackKey: process.env.GRG_AIPLATFORM_KEY,
  };
  process.env.VPS_AI_BASE_URL = 'http://127.0.0.1:8081/v1/';
  process.env.VPS_AI_API_KEY = 'environment-key';
  process.env.GRG_AIPLATFORM_KEY = '';
  const fixture = loadService({
    providers: { 'tenant-a': { provider: 'vps_engine', api_key: 'tenant-a-key', model: 'local-model', enabled: true } },
    modelList: [{ id: 'qwen-local' }, { id: 'qwen-local' }, { id: '' }, { name: 'missing-id' }],
  });
  try {
    const result = await fixture.service.listProviderModels({ providerId: 'vps_engine', companyId: 'tenant-a' });
    assert.deepEqual(result, { ok: true, provider: 'vps_engine', models: ['qwen-local'] });
    assert.match(fixture.queries[0].sql, /tenant_id\s*=\s*\$1/);
    assert.deepEqual(fixture.queries[0].params[0], 'tenant-a');
    assert.equal(fixture.modelRequests[0].url, 'http://127.0.0.1:8081/v1/models');
    assert.equal(fixture.modelRequests[0].config.headers.Authorization, 'Bearer tenant-a-key');
  } finally {
    fixture.restore();
    if (previous.baseUrl === undefined) delete process.env.VPS_AI_BASE_URL;
    else process.env.VPS_AI_BASE_URL = previous.baseUrl;
    if (previous.apiKey === undefined) delete process.env.VPS_AI_API_KEY;
    else process.env.VPS_AI_API_KEY = previous.apiKey;
    if (previous.fallbackKey === undefined) delete process.env.GRG_AIPLATFORM_KEY;
    else process.env.GRG_AIPLATFORM_KEY = previous.fallbackKey;
  }
});

test('local provider model sync reports gateway authentication failure without leaking credentials', async () => {
  const previousKey = process.env.VPS_AI_API_KEY;
  process.env.VPS_AI_API_KEY = 'invalid-test-key';
  const fixture = loadService({ modelListError: 401 });
  try {
    const result = await fixture.service.listProviderModels({ providerId: 'vps_engine', companyId: 'tenant-a' });
    assert.equal(result.ok, false);
    assert.equal(result.status, 502);
    assert.match(result.error, /Autenticação do provedor recusada/);
    assert.doesNotMatch(JSON.stringify(result), /invalid-test-key|tenant-a-key/);
  } finally {
    fixture.restore();
    if (previousKey === undefined) delete process.env.VPS_AI_API_KEY;
    else process.env.VPS_AI_API_KEY = previousKey;
  }
});

test('model sync rejects untrusted provider identifiers without making a network request', async () => {
  const fixture = loadService();
  try {
    const result = await fixture.service.listProviderModels({
      providerId: 'http://127.0.0.1:8081',
      companyId: 'tenant-a',
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.equal(fixture.queries.length, 0);
    assert.equal(fixture.modelRequests.length, 0);
  } finally { fixture.restore(); }
});

test('local provider auto selection uses the configured VPS model', async () => {
  const previous = {
    baseUrl: process.env.VPS_AI_BASE_URL,
    apiKey: process.env.VPS_AI_API_KEY,
    model: process.env.VPS_AI_MODEL,
  };
  process.env.VPS_AI_BASE_URL = 'http://127.0.0.1:8081/v1';
  process.env.VPS_AI_API_KEY = 'test-provider-key';
  process.env.VPS_AI_MODEL = 'local-qwen';
  const fixture = loadService();
  try {
    const result = await fixture.service.testProviderConnection(
      { id: 'vps_engine', model: 'auto' },
      { model: 'auto', message: 'Teste local.' }
    );
    assert.equal(result.ok, true);
    assert.equal(fixture.requests[0].url, 'http://127.0.0.1:8081/v1/chat/completions');
    assert.equal(fixture.requests[0].data.model, 'local-qwen');
    assert.equal(fixture.requests[0].config.headers.Authorization, 'Bearer test-provider-key');
  } finally {
    fixture.restore();
    for (const [key, value] of Object.entries({
      VPS_AI_BASE_URL: previous.baseUrl,
      VPS_AI_API_KEY: previous.apiKey,
      VPS_AI_MODEL: previous.model,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('integration status never uses another company global provider when tenant has no provider', async () => {
  const fixture = loadService();
  try {
    const status = await fixture.service.getAIIntegrationStatus(globalStore, 'tenant-a');
    assert.equal(status.aiOn, false);
    assert.equal(status.providerConfigured, false);
    assert.equal(fixture.requests.length, 0);
  } finally { fixture.restore(); }
});

test('official knowledge fallback never invents store payment or shipping policies', async () => {
  const { KnowledgeEngine } = require('../src/ai/evolutionary/knowledgeEngine');
  const engine = new KnowledgeEngine({ query: async () => ({ rows: [] }) });
  const prompt = await engine.compileOfficialKnowledgePrompt('tenant-a');
  assert.match(prompt, /Nenhuma política.*confirmada/);
  assert.doesNotMatch(prompt, /5%|10x|frete grátis|R\$ 500|15km|materiais de construção/);
});

test('provider readiness cache is isolated by tenant and refreshed after credential change', async () => {
  const providers = { 'tenant-a': { ...ownProvider }, 'tenant-b': { ...ownProvider, api_key: 'tenant-b-key' } };
  const fixture = loadService({ providers, failKeys: ['tenant-b-key'] });
  try {
    assert.equal((await fixture.service.getAIIntegrationStatus(globalStore, 'tenant-a')).aiOn, true);
    assert.equal((await fixture.service.getAIIntegrationStatus(globalStore, 'tenant-b')).aiOn, false);
    assert.equal(fixture.requests.length, 2);
    fixture.requests.length = 0;
    providers['tenant-b'].api_key = 'tenant-b-valid';
    assert.equal((await fixture.service.getAIIntegrationStatus(globalStore, 'tenant-b')).aiOn, true);
    assert.equal(fixture.requests.length, 1);
  } finally { fixture.restore(); }
});

test('manual test uses saved tenant agent and official connection knowledge without global examples', async () => {
  const fixture = loadService({ providers: { 'tenant-a': ownProvider }, agents: { 'tenant-a': [ownAgent] }, stores: { 'tenant-a': { id: 'store-1', name: 'Loja A', catalog_summary: 'Produto Oficial da Loja A', business_hours: '08h às 17h' } }, knowledge: { 'tenant-a:main': '\nPRECO_OFICIAL_TENANT_A: R$ 19,00' } });
  try {
    const result = await fixture.service.testAIConnection({ store: globalStore, companyId: 'tenant-a', sessionId: 'main', agentKey: 'camila', message: 'Qual o preço?' });
    assert.equal(result.ok, true);
    assert.match(result.fullPrompt, /PERSONALIDADE_SALVA/);
    assert.match(result.fullPrompt, /PRECO_OFICIAL_TENANT_A: R\$ 19,00/);
    assert.match(result.fullPrompt, /Produto Oficial da Loja A/);
    assert.match(result.fullPrompt, /Loja A/);
    assert.doesNotMatch(result.fullPrompt, /GLOBAL_|2\.490|2490|5%|10x|Produto Exemplo|Catálogo de Produtos/);
    assert.deepEqual(fixture.knowledgeReads, [{ companyId: 'tenant-a', sessionId: 'main' }]);
    assert.deepEqual(fixture.sessions, [{ companyId: 'tenant-a', sessionId: 'main' }]);
    assert.equal(fixture.requests[0].config.headers.Authorization, 'Bearer tenant-a-key');
    assert.equal(fixture.requests[0].data.model, 'tenant-model');
    assert.equal(fixture.events[0][1].tenantId, 'tenant-a');
    assert.equal(fixture.events[0][1].provider, 'openai');
    assert.doesNotMatch(JSON.stringify(fixture.events), /tenant-a-key|global-secret/);
  } finally { fixture.restore(); }
});

test('automatic response uses official knowledge from the verified company and connection', async () => {
  const fixture = loadService({ providers: { 'tenant-a': ownProvider }, agents: { 'tenant-a': [ownAgent] }, stores: { 'tenant-a': { id: 'store-1', name: 'Loja A', business_hours: '08h às 17h', catalog_summary: 'Produto Oficial da Loja A' } }, knowledge: { 'tenant-a:main': '\nHORARIO_OFICIAL_TENANT_A: 08h às 17h' } });
  try {
    const result = await fixture.service.processAI({ store: globalStore, companyId: 'tenant-a', agentName: 'camila', contact: { phone: '5511999999999', sessionId: 'main', conversationId: 1 }, history: [], message: 'Qual o horário?' });
    assert.equal(result.reply, 'Resposta verificada.');
    const prompt = fixture.requests.at(-1).data.messages[0].content;
    assert.match(prompt, /HORARIO_OFICIAL_TENANT_A/);
    assert.match(prompt, /PERSONALIDADE_SALVA/);
    assert.doesNotMatch(prompt, /GLOBAL_|2\.490|2490|5%|10x/);
    assert.deepEqual(fixture.knowledgeReads, [{ companyId: 'tenant-a', sessionId: 'main' }]);
    assert.equal(fixture.requests.at(-1).config.headers.Authorization, 'Bearer tenant-a-key');
  } finally { fixture.restore(); }
});

test('manual test asks for CEP before quoting and uses the selected store freight rule', async () => {
  const fixture = loadService({
    providers: { 'tenant-a': ownProvider },
    agents: { 'tenant-a': [ownAgent] },
    stores: { 'tenant-a': {
      id: 'store-1', name: 'Loja A',
      settings: { deliveryPricing: { mode: 'hybrid', baseFee: 20, basePercent: 10, regionalAddOns: { southeast: 0 } } },
    } },
  });
  try {
    const base = { companyId: 'tenant-a', sessionId: 'main', agentKey: 'camila', history: [{ role: 'assistant', content: 'Subtotal dos produtos: R$ 438,00' }] };
    const beforeCep = await fixture.service.testAIConnection({ ...base, providerId: 'openai', message: 'Quero entrega, como funciona?' });
    assert.match(beforeCep.fullPrompt, /ainda não informou CEP/);
    assert.doesNotMatch(beforeCep.fullPrompt, /Frete confirmado pelo cálculo configurado/);
    assert.match(beforeCep.response, /qual é o seu CEP/i);

    const quoted = await fixture.service.testAIConnection({ ...base, providerId: 'openai', message: 'Quero entrega no CEP 01001-000' });
    assert.match(quoted.response, /frete fica R\$\s*64/);
    assert.match(quoted.response, /total fica R\$\s*502,00/);
  } finally { fixture.restore(); }
});

test('manual test removes unrequested freight claims until the customer chooses delivery', async () => {
  const fixture = loadService({
    providers: { 'tenant-a': ownProvider },
    agents: { 'tenant-a': [ownAgent] },
    stores: { 'tenant-a': { id: 'store-1', name: 'Loja A' } },
    responseText: '20 itens: R$ 438,00. Subtotal dos produtos: R$ 438,00. Frete: R$ 31,34. Total com frete: R$ 469,34.',
  });
  try {
    const result = await fixture.service.testAIConnection({
      companyId: 'tenant-a', sessionId: 'main', agentKey: 'camila', providerId: 'openai',
      message: 'Queria 20 itens', history: [],
    });
    assert.match(result.response, /Subtotal dos produtos: R\$ 438,00/);
    assert.match(result.response, /prefere entrega ou retirada/i);
    assert.doesNotMatch(result.response, /Frete:\s*R\$\s*31,34|R\$\s*469,34/i);
  } finally { fixture.restore(); }
});

test('prompt refinement rejects global credentials when the tenant provider is missing', async () => {
  const fixture = loadService();
  try {
    await assert.rejects(() => fixture.service.refineAgentPrompt({ store: globalStore, companyId: 'tenant-a', currentPrompt: 'Prestativo', instruction: 'Seja curto' }), /Nenhum provedor/);
    assert.equal(fixture.requests.length, 0);
  } finally { fixture.restore(); }
});

test('prompt refinement sends through the selected tenant provider', async () => {
  const fixture = loadService({ providers: { 'tenant-a': ownProvider } });
  try {
    const result = await fixture.service.refineAgentPrompt({ store: globalStore, companyId: 'tenant-a', currentPrompt: 'Prestativo', instruction: 'Seja curto' });
    assert.equal(result, 'Resposta verificada.');
    assert.equal(fixture.requests[0].config.headers.Authorization, 'Bearer tenant-a-key');
    assert.equal(fixture.requests[0].data.model, 'tenant-model');
  } finally { fixture.restore(); }
});
