const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const db = require('../src/infrastructure/config/database');
const aiAgentService = require('../src/ai/agents/services/aiAgentService');
const aiModelRouter = require('../services/aiModelRouter');

test('listAgentVersions deduplicates multiple WhatsApp session rows when sessionId is omitted', async () => {
  const originalQuery = db.query;
  const calls = [];
  db.query = async (sql, params) => {
    calls.push({ sql, params });
    return {
      rows: [
        { id: 212, version_number: 8, session_id: 'rh', reason: 'configuration' },
        { id: 210, version_number: 7, session_id: 'rh', reason: 'configuration' },
      ],
    };
  };

  try {
    const rows = await aiAgentService.listAgentVersions('default', 'camila', 12);
    assert.equal(rows.length, 2);
    assert.match(calls[0].sql, /DISTINCT ON/i);
    assert.deepEqual(calls[0].params, ['default', 'camila', 12]);

    await aiAgentService.listAgentVersions('default', 'camila', 12, 'main');
    assert.doesNotMatch(calls[1].sql, /DISTINCT ON/i);
    assert.deepEqual(calls[1].params, ['default', 'camila', 'main', 12]);
  } finally {
    db.query = originalQuery;
  }
});

test('executeChatCompletion skips duplicate external provider models on 429 and respects totalBudgetMs', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalEnv = { ...process.env };
  process.env.OPENAI_API_KEY = 'sk-test-dummy';
  process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

  const attemptedModels = [];
  axios.get = async () => ({ data: { models: [{ name: 'qwen2.5:3b' }] } });
  axios.post = async (url, body) => {
    if (String(url).includes('11434')) {
      const err = new Error('timeout');
      err.code = 'ECONNABORTED';
      throw err;
    }
    attemptedModels.push(body?.model);
    const err = new Error('Quota exceeded');
    err.response = { status: 429, data: { error: { message: 'quota exceeded' } } };
    throw err;
  };

  try {
    const res = await aiModelRouter.executeChatCompletion({
      companyId: 'default',
      agentKey: 'camila',
      routingMode: 'AUTO',
      messages: [{ role: 'user', content: 'Oi' }],
      timeoutMs: 4000,
      totalBudgetMs: 6000,
      dryRun: true,
    });
    assert.equal(res.ok, false);
    // Should only hit OpenAI once across its 3 models (gpt-4o / gpt-4.1-mini / gpt-4o-mini) due to 429 short-circuit
    assert.ok(attemptedModels.length <= 1, `Expected <= 1 OpenAI attempt, got ${attemptedModels.length}`);
  } finally {
    axios.post = originalPost;
    axios.get = originalGet;
    process.env = originalEnv;
  }
});
