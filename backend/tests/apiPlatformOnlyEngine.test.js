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
