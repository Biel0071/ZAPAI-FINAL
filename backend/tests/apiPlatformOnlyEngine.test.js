'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');

function withMockedModules(mocks, fn) {
  const saved = new Map();
  for (const [modPath, modExports] of Object.entries(mocks)) {
    const resolved = require.resolve(modPath);
    saved.set(resolved, require.cache[resolved]);
    if (modExports === null) {
      delete require.cache[resolved];
    } else {
      require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: modExports };
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [resolved, prev] of saved.entries()) {
        if (prev) require.cache[resolved] = prev;
        else delete require.cache[resolved];
      }
    });
}

test('API Platform only: missing vault key strictly blocks chat, STT, and TTS with API_PLATFORM_KEY_REQUIRED (no env/local fallback)', async () => {
  const prevEnvKey = process.env.API_PLATFORM_KEY;
  const prevVpsKey = process.env.VPS_AI_API_KEY;
  process.env.API_PLATFORM_KEY = 'ap_env_should_not_bypass';
  process.env.VPS_AI_API_KEY = 'ap_vps_should_not_bypass';

  const dbPath = '../src/infrastructure/config/database';
  const vaultPath = '../services/aiCredentialVault';
  const routerPath = '../services/aiModelRouter';
  const aiPath = '../services/ai.service';
  const audioGenPath = '../services/audioGenerationService';

  try {
    await withMockedModules(
      {
        [dbPath]: {
          query: async () => ({ rows: [] }),
        },
        [vaultPath]: null,
        [routerPath]: null,
        [aiPath]: null,
        [audioGenPath]: null,
      },
      async () => {
        const aiCredentialVault = require(vaultPath);
        const aiModelRouter = require(routerPath);
        const aiService = require(aiPath);
        const audioGenerationService = require(audioGenPath);

        const cred = await aiCredentialVault.resolveEffectiveCredential({
          companyId: 'tenant-nokey',
          agentKey: 'camila',
          providerId: 'api_platform',
        });
        assert.equal(cred, null);

        const chatRes = await aiModelRouter.executeChatCompletion({
          companyId: 'tenant-nokey',
          agentKey: 'camila',
          messages: [{ role: 'user', content: 'oi' }],
        });
        assert.equal(chatRes.ok, false);
        assert.equal(chatRes.errorCode, 'API_PLATFORM_KEY_REQUIRED');
        assert.equal(chatRes.requiresApiKey, true);

        await assert.rejects(
          () => aiService.transcribeAudio({ mediaUrl: 'data:audio/ogg;base64,T2dnUw==', companyId: 'tenant-nokey' }),
          (err) => err?.code === 'API_PLATFORM_KEY_REQUIRED' && err?.requiresApiKey === true
        );

        await assert.rejects(
          () => audioGenerationService.generateVoice({ text: 'Olá teste', companyId: 'tenant-nokey' }),
          (err) => err?.code === 'API_PLATFORM_KEY_REQUIRED' && err?.requiresApiKey === true
        );
      }
    );
  } finally {
    if (prevEnvKey !== undefined) process.env.API_PLATFORM_KEY = prevEnvKey;
    else delete process.env.API_PLATFORM_KEY;
    if (prevVpsKey !== undefined) process.env.VPS_AI_API_KEY = prevVpsKey;
    else delete process.env.VPS_AI_API_KEY;
  }
});

function buildSilentWavBase64() {
  const header = Buffer.alloc(44);
  const dataBytes = 320;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20);  // PCM format
  header.writeUInt16LE(1, 22);  // Mono
  header.writeUInt32LE(8000, 24); // Sample rate
  header.writeUInt32LE(16000, 28); // Byte rate
  header.writeUInt16LE(2, 32);  // Block align
  header.writeUInt16LE(16, 34); // Bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);
  return Buffer.concat([header, Buffer.alloc(dataBytes)]).toString('base64');
}

test('API Platform only: chat, STT, and TTS call API Platform endpoints with x-api-key and convert TTS WAV to OGG/Opus', async () => {
  const calls = [];
  const sampleWavB64 = buildSilentWavBase64();

  const axiosMock = {
    get: async (url, cfg) => {
      calls.push({ method: 'GET', url, headers: cfg?.headers });
      return { data: { data: [{ id: 'auto' }, { id: 'jev-cloud' }] } };
    },
    post: async (url, body, cfg) => {
      calls.push({ method: 'POST', url, body, headers: cfg?.headers });
      if (url.endsWith('/v1/chat/completions')) {
        return {
          data: {
            choices: [{ message: { content: 'Resposta via API Platform!' } }],
            usage: { prompt_tokens: 15, completion_tokens: 8, total_tokens: 23 },
          },
        };
      }
      if (url.endsWith('/v1/audio') && body?.type === 'stt') {
        return { data: { success: true, result: { text: 'Quero dez cimentos' } } };
      }
      if (url.endsWith('/v1/audio') && body?.type === 'tts') {
        return { data: { success: true, result: { audio: sampleWavB64, mimeType: 'audio/wav' } } };
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  };

  const vaultPath = '../services/aiCredentialVault';
  const routerPath = '../services/aiModelRouter';
  const aiPath = '../services/ai.service';
  const audioGenPath = '../services/audioGenerationService';
  const zaiUsagePath = '../services/zaiUsageService';
  const axiosPath = require.resolve('axios');
  const prevAxios = require.cache[axiosPath];
  const prevChatModel = process.env.API_PLATFORM_CHAT_MODEL;

  try {
    process.env.API_PLATFORM_CHAT_MODEL = 'qwen2.5:0.5b';
    require.cache[axiosPath] = { id: axiosPath, filename: axiosPath, loaded: true, exports: axiosMock };
    await withMockedModules(
      {
        [vaultPath]: {
          PROVIDER_ALIASES: { api_platform: 'zai', vps_engine: 'zai' },
          normalizeProviderId: (p) => (p === 'api_platform' || p === 'vps_engine' ? 'zai' : p),
          resolveEffectiveCredential: async () => ({
            credentialId: 9,
            scope: 'company',
            companyId: 'tenant-ok',
            providerId: 'zai',
            defaultModel: 'auto',
            apiKey: 'ap_test_secret_123456',
          }),
          listMaskedCredentials: async () => [{ id: 9, provider_id: 'zai', enabled: true, key_hint: 'ap_te...3456' }],
          updateCredentialHealth: async () => {},
        },
        [zaiUsagePath]: {
          consumeUsage: async () => ({ ok: true }),
          getUsage: async () => ({ ok: true }),
          isAdminRole: () => true,
        },
        [routerPath]: null,
        [aiPath]: null,
        [audioGenPath]: null,
      },
      async () => {
        const aiModelRouter = require(routerPath);
        const aiService = require(aiPath);
        const audioGenerationService = require(audioGenPath);

        const chatRes = await aiModelRouter.executeChatCompletion({
          companyId: 'tenant-ok',
          agentKey: 'camila',
          messages: [{ role: 'user', content: 'ola' }],
        });
        assert.equal(chatRes.ok, true);
        assert.equal(chatRes.providerId, 'api_platform');
        assert.equal(chatRes.reply, 'Resposta via API Platform!');
        const chatCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/chat/completions'));
        assert.ok(chatCall);
        assert.equal(chatCall.body.model, 'qwen2.5:0.5b');
        assert.equal(chatCall.headers['x-api-key'], 'ap_test_secret_123456');

        const sttText = await aiService.transcribeAudio({
          mediaUrl: 'data:audio/ogg;base64,T2dnUw==',
          companyId: 'tenant-ok',
        });
        assert.equal(sttText, 'Quero dez cimentos');
        const sttCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/audio') && c.body?.type === 'stt');
        assert.ok(sttCall);
        assert.equal(sttCall.headers['x-api-key'], 'ap_test_secret_123456');

        const ttsRes = await audioGenerationService.generateVoice({
          text: `Teste voz unico ${Date.now()}`,
          companyId: 'tenant-ok',
          agentKey: 'camila',
        });
        assert.equal(ttsRes.success, true);
        assert.match(ttsRes.filePath, /\.ogg$/);
        const oggStat = await fs.stat(ttsRes.filePath);
        assert.ok(oggStat.size > 0);
        await fs.unlink(ttsRes.filePath).catch(() => {});

        const ttsCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/audio') && c.body?.type === 'tts');
        assert.ok(ttsCall);
        assert.equal(ttsCall.headers['x-api-key'], 'ap_test_secret_123456');
      }
    );
  } finally {
    if (prevChatModel !== undefined) process.env.API_PLATFORM_CHAT_MODEL = prevChatModel;
    else delete process.env.API_PLATFORM_CHAT_MODEL;
    if (prevAxios) require.cache[axiosPath] = prevAxios;
    else delete require.cache[axiosPath];
  }
});

test('API Platform super-intelligence: model-specific parameter profiles, <think> stripping, native usage.{prompt,completion,total}, and LAYA /v1/decide routing', async () => {
  const prevChatModel = process.env.API_PLATFORM_CHAT_MODEL;
  delete process.env.API_PLATFORM_CHAT_MODEL;

  const axiosPath = require.resolve('axios');
  const prevAxios = require.cache[axiosPath];
  const vaultPath = '../services/aiCredentialVault';
  const routerPath = '../services/aiModelRouter';
  const zaiUsagePath = '../services/zaiUsageService';
  const postCalls = [];

  const axiosMock = {
    get: async (url) => {
      if (url.endsWith('/v1/models')) {
        return {
          data: {
            data: [
              { id: 'auto' },
              { id: 'laya-system1' },
              { id: 'jev-cloud' },
              { id: 'qwen2.5:3b' },
              { id: 'granite3.1-moe:3b' },
              { id: 'qwen2.5-coder:3b' },
              { id: 'deepseek-r1:1.5b' },
              { id: 'qwen3.5:0.8b' },
            ],
          },
        };
      }
      if (url.endsWith('/v1/accounts')) {
        return {
          data: {
            accounts: [{ id: 'acct_ollama_1', providerName: 'ollama', enabled: true }],
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    },
    post: async (url, body) => {
      postCalls.push({ url, body });
      if (url.endsWith('/v1/decide')) {
        const isCode = /sql|typescript|código|codigo/i.test(body.prompt || '');
        return {
          data: {
            provider: 'laya',
            model: 'laya-system1',
            result: {
              decision: isCode ? 'coding' : 'standard',
              selectedModel: isCode ? 'deepseek-coder:6.7b' : 'qwen2.5:3b',
              confidence: 0.96,
              reason: isCode ? 'Coding detected' : 'Standard chat',
              metadata: { engine: 'LAYA-System1-Local' },
            },
          },
        };
      }
      if (url.endsWith('/v1/chat/completions')) {
        const content = body.model === 'deepseek-r1:1.5b'
          ? '<think>calculando passos internos...</think>\nResposta final objetiva ao cliente!'
          : `OK from ${body.model}`;
        return {
          data: {
            choices: [{ message: { content } }],
            usage: { prompt: 120, completion: 25, total: 145 },
            _gateway: { executionId: 'exec_test_1', mode: 'STANDARD', provider: 'ollama', cache: 'MISS' },
          },
        };
      }
      throw new Error(`Unexpected POST ${url}`);
    },
  };

  try {
    require.cache[axiosPath] = { id: axiosPath, filename: axiosPath, loaded: true, exports: axiosMock };
    await withMockedModules(
      {
        [vaultPath]: {
          PROVIDER_ALIASES: { api_platform: 'zai', vps_engine: 'zai' },
          normalizeProviderId: (p) => (p === 'api_platform' || p === 'vps_engine' ? 'zai' : p),
          resolveEffectiveCredential: async () => ({
            credentialId: 12,
            scope: 'master',
            companyId: 'default',
            providerId: 'zai',
            defaultModel: 'auto',
            apiKey: 'ap_test_super_999',
          }),
          listMaskedCredentials: async () => [],
          updateCredentialHealth: async () => {},
        },
        [zaiUsagePath]: {
          consumeUsage: async () => ({ ok: true }),
          getUsage: async () => ({ ok: true }),
          isAdminRole: () => true,
        },
        [routerPath]: null,
      },
      async () => {
        const router = require(routerPath);

        assert.equal(router.resolveModelParameterProfile('qwen2.5-coder:3b').topP, 0.85);
        assert.equal(router.resolveModelParameterProfile('deepseek-r1:1.5b').minMaxTokens, 640);
        assert.equal(router.resolveModelParameterProfile('qwen3.5:0.8b').minMaxTokens, 512);
        assert.equal(router.resolveModelParameterProfile('kimi-k2-thinking').family, 'kimi');
        assert.equal(
          router.sanitizeModelReply('<think>segredo</think>\nOlá! Tudo bem?', { stripThinking: true }),
          'Olá! Tudo bem?'
        );
        assert.equal(
          router.sanitizeModelReply('Identifiquei uma tarefa de código/desenvolvimento. Ativando modelo especialista DeepSeek-Coder.', {}),
          ''
        );

        // Coding query -> LAYA detects coding -> selects active qwen2.5-coder:3b with coder params
        const codeRes = await router.executeChatCompletion({
          companyId: 'default',
          routingMode: 'AUTO',
          modelId: 'auto',
          systemPrompt: 'Assistente',
          messages: [{ role: 'user', content: 'Escreva uma query SQL em typescript' }],
          temperature: 0.9,
          maxTokens: 200,
        });
        assert.equal(codeRes.ok, true);
        assert.equal(codeRes.modelId, 'qwen2.5-coder:3b');
        assert.equal(codeRes.isEstimatedTokens, false);
        assert.equal(codeRes.totalTokens, 145);
        assert.equal(codeRes.layaDecision?.decision, 'coding');
        assert.equal(codeRes.effectiveTemperature, 0.6); // Clamped to coder profile maxTemp
        assert.equal(codeRes.effectiveTopP, 0.85);
        const sentChatCall = postCalls.find((c) => c.url.endsWith('/v1/chat/completions'));
        assert.ok(sentChatCall);
        assert.equal(sentChatCall.body.provider, 'ollama', 'Local models must pass provider=ollama to avoid API Platform 502 smart-router overhead');
        assert.equal(sentChatCall.body.providerAccountId, 'acct_ollama_1', 'Local models must pass authoritative providerAccountId from /v1/accounts');
        assert.equal('routingPolicy' in sentChatCall.body, false, 'Must not trigger API Platform smart-router 502 with routingPolicy in POST body');
        assert.equal(router.resolveApiPlatformUpstreamProvider('granite3.1-moe:3b'), 'ollama');
        assert.equal(router.resolveApiPlatformUpstreamProvider('kimi-k2'), undefined);

        // DeepSeek-R1 specific call -> strips <think> and enforces minMaxTokens >= 896
        const r1Res = await router.executeChatCompletion({
          companyId: 'default',
          routingMode: 'SPECIFIC',
          modelId: 'deepseek-r1:1.5b',
          systemPrompt: 'Assistente',
          messages: [{ role: 'user', content: 'Explique o cálculo' }],
          temperature: 0.2,
          maxTokens: 180,
        });
        assert.equal(r1Res.ok, true);
        assert.equal(r1Res.reply, 'Resposta final objetiva ao cliente!');
        assert.equal(r1Res.effectiveTemperature, 0.5); // Clamped to deepseek-r1 minTemp
        assert.equal(r1Res.effectiveMaxTokens, 640);
        assert.equal(r1Res.effectiveTopP, 0.95);
      }
    );
  } finally {
    if (prevChatModel !== undefined) process.env.API_PLATFORM_CHAT_MODEL = prevChatModel;
    else delete process.env.API_PLATFORM_CHAT_MODEL;
    if (prevAxios) require.cache[axiosPath] = prevAxios;
    else delete require.cache[axiosPath];
  }
});

test('Prompt budget: compileSystemPrompt keeps simple greetings compact (<2200 chars) while preserving commercial pricing prompts', () => {
  const aiService = require('../services/ai.service');
  const heavyAgent = {
    name: 'Camila',
    role: 'Assistente de Vendas',
    personality: 'P'.repeat(2000),
    products: 'ITEM'.repeat(600),
    rules: 'R'.repeat(1500),
    faq: 'F'.repeat(900),
    memory: 'M'.repeat(700),
  };
  const heavyStore = {
    name: 'Depósito Teste',
    address: 'Av Teste, 100',
    instagram: 'https://instagram.com/teste',
    products: 'DBPROD'.repeat(400),
    catalog_summary: 'SUM'.repeat(500),
  };

  const greetingPrompt = aiService.compileSystemPrompt(heavyAgent, heavyStore, {
    message: 'Bom dia',
    history: [],
    isTest: true,
  });
  assert.ok(greetingPrompt.length < 1500, `Expected compact greeting prompt <1500 chars, got ${greetingPrompt.length}`);
  assert.match(greetingPrompt, /Depósito Teste/);

  const compoundGreetingPrompt = aiService.compileSystemPrompt(heavyAgent, heavyStore, {
    message: 'Bom dia, tudo bem?',
    history: [],
    isTest: true,
  });
  assert.ok(compoundGreetingPrompt.length < 1500, `Expected compact compound greeting prompt <1500 chars, got ${compoundGreetingPrompt.length}`);

  const generalFaqPrompt = aiService.compileSystemPrompt(heavyAgent, heavyStore, {
    message: 'Vocês aceitam Pix ou parcelam no cartão?',
    history: [],
    isTest: true,
  });
  assert.ok(generalFaqPrompt.length < 2600, `Expected general Q&A prompt <2600 chars, got ${generalFaqPrompt.length}`);
  assert.ok(!generalFaqPrompt.includes('DBPRODDBPROD'), 'General Pix FAQ must not dump unrelated raw product catalog');

  const commercialPrompt = aiService.compileSystemPrompt(heavyAgent, heavyStore, {
    message: 'Quero 10 cimentos',
    history: [],
    catalogPricingPrompt: '[CÁLCULO VERIFICADO]\n- 10 Cimento = R$ 219,00',
    isTest: true,
  });
  assert.ok(commercialPrompt.length < 2600, `Expected compact commercial prompt <2600 chars, got ${commercialPrompt.length}`);
  assert.match(commercialPrompt, /10 Cimento = R\$ 219,00/);
  assert.ok(!commercialPrompt.includes('DBPRODDBPROD'), 'Should omit raw DB dump when deterministic catalogPricingPrompt is present');
});

test('catalogPricingEngine.reconcilePricingReply fixes hallucinated LLM totals while preserving accurate replies', () => {
  const { reconcilePricingReply } = require('../services/catalogPricingEngine');
  const analysis = {
    matchedItems: [
      { name: 'CIMENTO LIZ - CP4', unitPrice: 21.9, unitLabel: 'un', quantity: 10, hasExplicitQuantity: true, lineTotal: 219.0 },
      { name: 'CHURRASQUEIRA - PRÉ-MOLDADA', unitPrice: 990.0, unitLabel: 'un', quantity: 1, hasExplicitQuantity: true, lineTotal: 990.0 },
    ],
    ambiguousMatches: [
      {
        query: 'tijolos',
        requestedQuantity: 100,
        hasExplicitQuantity: true,
        variants: [
          { name: 'TIJOLO 12 FUROS', unitPrice: 900, lineTotal: 90.0 },
          { name: 'TIJOLO 9 FUROS', unitPrice: 850, lineTotal: 85.0 },
          { name: 'TIJOLO 8 FUROS', unitPrice: 780, lineTotal: 78.0 },
        ],
      },
    ],
    productsSubtotal: 1209.0,
    freight: null,
    orderTotal: 1209.0,
  };

  const hallucinated = 'Olá! O total para o pedido é R$ 3.850,00.';
  const fixed = reconcilePricingReply(hallucinated, analysis);
  assert.ok(!fixed.includes('3.850'), 'Must remove hallucinated total');
  assert.match(fixed, /R\$ 219,00/);
  assert.match(fixed, /R\$ 990,00/);
  assert.match(fixed, /R\$ 90,00/);
  assert.match(fixed, /R\$ 85,00/);
  assert.match(fixed, /R\$ 78,00/);
  assert.match(fixed, /Qual opção/i);

  const faithful = 'Olá! 10x Cimento Liz sai R$ 219,00 e 1x Churrasqueira Pré-Moldada sai R$ 990,00. Para 100 tijolos temos 12 furos (R$ 90,00), 9 furos (R$ 85,00) ou 8 furos (R$ 78,00). Qual você prefere?';
  assert.equal(reconcilePricingReply(faithful, analysis), faithful);
});
