'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');

function withMockedModules(mocks, fn) {
  const originals = new Map();
  for (const [id, mod] of Object.entries(mocks)) {
    originals.set(id, require.cache[id]);
    if (mod === null) {
      delete require.cache[id];
    } else {
      require.cache[id] = { id, filename: id, loaded: true, exports: mod };
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [id, orig] of originals.entries()) {
        if (orig) require.cache[id] = orig;
        else delete require.cache[id];
      }
    });
}

test('parseApiPlatformCompletionPayload extracts SSE delta content, gateway meta, and usage', () => {
  const router = require('../services/aiModelRouter');
  const sseBody = [
    'data: {"_gateway":{"executionId":"exec_1","provider":"nvidia","cache":"MISS"}}',
    '',
    'data: {"id":"cmpl_1","choices":[{"index":0,"delta":{"content":"Temos sim. "}}]}',
    '',
    'data: {"id":"cmpl_1","choices":[{"index":0,"delta":{"content":"100 cimentos = R$ 2.190,00."}}],"usage":{"prompt_tokens":120,"completion_tokens":18,"total_tokens":138}}',
    '',
    'data: [DONE]',
  ].join('\n');

  const decoded = router.parseApiPlatformCompletionPayload(sseBody);
  assert.equal(decoded.content, 'Temos sim. 100 cimentos = R$ 2.190,00.');
  assert.equal(decoded.usage.total_tokens, 138);
  assert.equal(decoded.gateway.provider, 'nvidia');
});

test('nvidia nemotron profile and upstream provider resolution prevent empty truncation', () => {
  const router = require('../services/aiModelRouter');
  assert.equal(router.resolveApiPlatformUpstreamProvider('nvidia/nemotron-3.5-super-vl-120b-a12b'), 'nvidia');
  const profile = router.resolveModelParameterProfile('nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.equal(profile.family, 'nvidia-nemotron');
  assert.ok(profile.minMaxTokens >= 2048);
  assert.equal(profile.disableThinkingKwargs, true);
});

test('executeChatCompletion collaborates across LAYA + NVIDIA cloud + local Ollama failover and reports modelsUsed', async () => {
  const postCalls = [];
  const origPost = axios.post;
  const origGet = axios.get;

  axios.get = async (url) => {
    if (String(url).includes('/v1/accounts')) {
      return { data: { accounts: [{ id: 'acc_nv', providerName: 'nvidia', enabled: true, status: 'active' }] } };
    }
    return {
      data: {
        data: [
          { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
          { id: 'qwen2.5:1.5b' },
          { id: 'qwen2.5:0.5b' },
        ],
      },
    };
  };

  axios.post = async (url, body) => {
    if (String(url).includes('/v1/decide')) {
      return {
        data: {
          provider: 'laya',
          result: {
            decision: 'sales',
            selectedModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          },
        },
      };
    }
    if (String(url).includes('/chat/completions')) {
      postCalls.push({
        model: body.model,
        stream: body.stream,
        provider: body.provider,
        providerAccountId: body.providerAccountId,
        chat_template_kwargs: body.chat_template_kwargs,
      });
      if (body.model === 'nvidia/nemotron-3.5-super-vl-120b-a12b') {
        const err = new Error('Nvidia upstream busy');
        err.response = { status: 503, data: { message: 'busy' } };
        throw err;
      }
      return {
        data: [
          'data: {"_gateway":{"executionId":"exec_2","provider":"ollama"}}',
          'data: {"choices":[{"index":0,"delta":{"content":"100 cimentos = R$ 2.190,00. Também temos caixa d\'água."}}],"usage":{"prompt_tokens":90,"completion_tokens":20,"total_tokens":110}}',
          'data: [DONE]',
        ].join('\n'),
      };
    }
    throw new Error(`Unexpected POST ${url}`);
  };

  try {
    await withMockedModules(
      {
        [require.resolve('../services/aiCredentialVault')]: {
          ...require('../services/aiCredentialVault'),
          resolveEffectiveCredential: async () => ({ apiKey: 'ap_live_test_123', credentialId: 2, scope: 'company' }),
          updateCredentialHealth: async () => {},
        },
        [require.resolve('../services/layaDecisionService')]: {
          decideRoute: async () => ({ used: true, decision: 'sales', latencyMs: 5 }),
        },
        [require.resolve('../services/aiModelRouter')]: null,
      },
      async () => {
        const router = require('../services/aiModelRouter');
        const exec = await router.executeChatCompletion({
          companyId: 'default',
          agentKey: 'camila',
          routingMode: 'AUTO',
          modelId: 'auto',
          systemPrompt: 'Você é Camila.',
          messages: [{ role: 'user', content: 'queria 100 cimentos e tem alguma caixa d\'agua' }],
          timeoutMs: 45000,
        });

        assert.equal(exec.ok, true);
        assert.equal(postCalls[0].model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
        assert.equal(postCalls[0].stream, false);
        assert.equal(postCalls[0].provider, 'nvidia');
        assert.equal(postCalls[0].providerAccountId, 'acc_nv');
        assert.deepEqual(postCalls[0].chat_template_kwargs, { enable_thinking: false });
        assert.equal(postCalls[1].model, 'qwen2.5:1.5b');
        assert.equal(exec.modelId, 'qwen2.5:1.5b');
        assert.deepEqual(exec.modelsUsed, [
          'laya',
          'nvidia/nemotron-3.5-super-vl-120b-a12b',
          'qwen2.5:1.5b',
        ]);
      }
    );
  } finally {
    axios.post = origPost;
    axios.get = origGet;
  }
});

test('humanAttendanceLearner casts conversation_id to text and conversationMerger guards runtime states table', () => {
  const learnerSrc = fs.readFileSync(
    path.join(__dirname, '../src/ai/evolutionary/humanAttendanceLearner.js'),
    'utf8'
  );
  assert.match(learnerSrc, /prior\.conversation_id\s*=\s*c\.id::text/);

  const mergerSrc = fs.readFileSync(
    path.join(__dirname, '../services/whatsapp/persistence/conversationMerger.js'),
    'utf8'
  );
  assert.match(mergerSrc, /to_regclass\('public\.conversation_runtime_states'\)/);
});
