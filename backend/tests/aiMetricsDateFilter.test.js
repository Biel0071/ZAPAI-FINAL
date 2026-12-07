'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');

test.after(async () => {
  try {
    const db = require('../src/infrastructure/config/database');
    if (typeof db.closeDatabase === 'function') await db.closeDatabase();
    else if (db.pool && typeof db.pool.end === 'function') await db.pool.end();
  } catch (_) {}
});

test('aiLogService.resolveDateRange handles today, 7d, 30d, all, and custom (including swapped dates)', () => {
  const { resolveDateRange } = require('../services/aiLogService');

  const today = resolveDateRange({ datePreset: 'today' });
  assert.equal(today.datePreset, 'today');
  assert.ok(today.startDate);
  assert.equal(today.endDate, null);

  const d7 = resolveDateRange({ datePreset: '7d' });
  assert.equal(d7.datePreset, '7d');
  assert.ok(new Date(d7.startDate).getTime() < new Date(today.startDate).getTime());

  const d30 = resolveDateRange({ datePreset: '30d' });
  assert.equal(d30.datePreset, '30d');
  assert.ok(new Date(d30.startDate).getTime() < new Date(d7.startDate).getTime());

  const all = resolveDateRange({ datePreset: 'all' });
  assert.equal(all.datePreset, 'all');
  assert.equal(all.startDate, null);
  assert.equal(all.endDate, null);

  const customSwapped = resolveDateRange({
    datePreset: 'custom',
    startDate: '2026-11-20',
    endDate: '2026-11-10',
  });
  assert.equal(customSwapped.datePreset, 'custom');
  assert.ok(new Date(customSwapped.startDate).getTime() <= new Date(customSwapped.endDate).getTime());
});

test('aiLogService.getMetrics filters by datePreset, custom range, agentKey, and estimates from messages when ai_logs is 0', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const priorDb = require.cache[dbPath];
  const servicePath = require.resolve('../services/aiLogService');
  const priorService = require.cache[servicePath];

  const fsOriginals = {};
  for (const name of ['access', 'mkdir', 'readFile', 'writeFile', 'rename']) fsOriginals[name] = fs[name];
  fs.access = async () => {};
  fs.mkdir = async () => {};
  fs.readFile = async () => '[]';
  fs.writeFile = async () => {};
  fs.rename = async () => {};

  const seenQueries = [];
  require.cache[dbPath] = {
    exports: {
      query: async (sql, params) => {
        seenQueries.push({ sql, params });
        if (sql.includes('FROM ai_logs a') && sql.includes('a.timestamp >= CURRENT_DATE')) {
          return { rows: [{ total: 0, prompt: 0, completion: 0, total_cost: 0, avg_latency: null, count: 0 }] };
        }
        if (sql.includes('FROM ai_logs a') && sql.includes('tokens_30d')) {
          return { rows: [{ tokens_total: 1200, tokens_30d: 800 }] };
        }
        if (sql.includes('FROM ai_logs a') && sql.includes('a.timestamp >= $')) {
          return { rows: [{ total: 0, prompt: 0, completion: 0, count: 0 }] };
        }
        if (sql.includes('FROM messages') && sql.includes("DATE_TRUNC('day'")) {
          return { rows: [{ count: 0, total_chars: 0 }] };
        }
        if (sql.includes('FROM messages')) {
          return { rows: [{ count: 4, total_chars: 400 }] };
        }
        if (sql.includes('SELECT a.provider')) {
          return { rows: [{ provider: 'zai' }] };
        }
        if (sql.includes('FROM agent_memory_nodes')) {
          return { rows: [{ count: 12 }] };
        }
        return { rows: [] };
      },
    },
  };
  delete require.cache[servicePath];
  const aiLogService = require(servicePath);

  try {
    const res7d = await aiLogService.getMetrics({ databaseEnabled: true }, 'main', 'tenant-x', {
      datePreset: '7d',
      agentKey: 'atendente_1',
    });

    assert.equal(res7d.datePreset, '7d');
    assert.equal(res7d.repliesInPeriod, 4);
    assert.equal(res7d.completionTokensInPeriod, 100);
    assert.equal(res7d.promptTokensInPeriod, 5000);
    assert.equal(res7d.tokensInPeriod, 5100);
    assert.equal(res7d.providerLabel, 'Provedor ZAI / API Platform');
    assert.equal(res7d.memoryFacts, 12);

    const periodAiLogQuery = seenQueries.find((q) => q.sql.includes('FROM ai_logs a') && q.sql.includes('LOWER(COALESCE(a.agent_key'));
    assert.ok(periodAiLogQuery);
    assert.equal(periodAiLogQuery.params[0], 'tenant-x');
    assert.equal(periodAiLogQuery.params[1], 'main');
    assert.equal(periodAiLogQuery.params[2], 'atendente_1');
  } finally {
    for (const [name, original] of Object.entries(fsOriginals)) fs[name] = original;
    if (priorDb) require.cache[dbPath] = priorDb; else delete require.cache[dbPath];
    if (priorService) require.cache[servicePath] = priorService; else delete require.cache[servicePath];
  }
});

test('aiLogService.getMetrics JSON fallback filters strictly by tenant and custom dates', async () => {
  const dbPath = require.resolve('../src/infrastructure/config/database');
  const priorDb = require.cache[dbPath];
  const servicePath = require.resolve('../services/aiLogService');
  const priorService = require.cache[servicePath];

  const now = Date.now();
  const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString();
  const twentyDaysAgo = new Date(now - 20 * 86_400_000).toISOString();
  const jsonLogs = JSON.stringify([
    { companyId: 'tenant-1', sessionId: 's1', agentKey: 'camila', conversationId: '1', timestamp: twoDaysAgo, totalTokens: 300, promptTokens: 200, completionTokens: 100, provider: 'zai' },
    { companyId: 'tenant-1', sessionId: 's1', agentKey: 'camila', conversationId: '1', timestamp: twentyDaysAgo, totalTokens: 900, promptTokens: 700, completionTokens: 200, provider: 'zai' },
    { companyId: 'tenant-2', sessionId: 's1', agentKey: 'camila', conversationId: '2', timestamp: twoDaysAgo, totalTokens: 9999, promptTokens: 9000, completionTokens: 999, provider: 'openai' },
  ]);

  const fsOriginals = {};
  for (const name of ['access', 'mkdir', 'readFile', 'writeFile', 'rename']) fsOriginals[name] = fs[name];
  fs.access = async () => {};
  fs.mkdir = async () => {};
  fs.readFile = async () => jsonLogs;
  fs.writeFile = async () => {};
  fs.rename = async () => {};

  require.cache[dbPath] = { exports: { query: async () => { throw new Error('offline'); } } };
  delete require.cache[servicePath];
  const aiLogService = require(servicePath);

  try {
    const res7d = await aiLogService.getMetrics({ databaseEnabled: false }, 's1', 'tenant-1', {
      datePreset: '7d',
      agentKey: 'camila',
    });
    assert.equal(res7d.repliesInPeriod, 1);
    assert.equal(res7d.tokensInPeriod, 300);
    assert.equal(res7d.providerLabel, 'Provedor ZAI / API Platform');

    const res30d = await aiLogService.getMetrics({ databaseEnabled: false }, 's1', 'tenant-1', {
      datePreset: '30d',
      agentKey: 'camila',
    });
    assert.equal(res30d.repliesInPeriod, 2);
    assert.equal(res30d.tokensInPeriod, 1200);
    assert.equal(res30d.tokens30d, 1200);
    assert.equal(res30d.tokensTotal, 1200);
  } finally {
    for (const [name, original] of Object.entries(fsOriginals)) fs[name] = original;
    if (priorDb) require.cache[dbPath] = priorDb; else delete require.cache[dbPath];
    if (priorService) require.cache[servicePath] = priorService; else delete require.cache[servicePath];
  }
});

test('aiController.getAiMetrics honors startDate/endDate as custom range even when datePreset is omitted', async () => {
  const aiLogPath = require.resolve('../services/aiLogService');
  const priorAiLog = require.cache[aiLogPath];
  const aiSvcPath = require.resolve('../services/ai.service');
  const priorAiSvc = require.cache[aiSvcPath];
  const ctrlPath = require.resolve('../src/api/controllers/aiController');
  const priorCtrl = require.cache[ctrlPath];

  let capturedOpts = null;
  require.cache[aiLogPath] = {
    exports: {
      getMetrics: async (_store, _sessionId, _companyId, opts) => {
        capturedOpts = opts;
        return {
          tokensToday: 0,
          messagesToday: 0,
          tokensTotal: 100,
          tokens30d: 100,
          memoryFacts: 2,
          repliesInPeriod: 3,
          tokensInPeriod: 300,
          promptTokensInPeriod: 200,
          completionTokensInPeriod: 100,
          datePreset: opts.datePreset,
          startDate: opts.startDate,
          endDate: opts.endDate,
          providerLabel: 'Provedor ZAI / API Platform',
        };
      },
      formatProviderLabel: () => 'Provedor ZAI / API Platform',
    },
  };
  require.cache[aiSvcPath] = {
    exports: {
      processAI: async () => null,
      testAIConnection: async () => null,
      testProviderConnection: async () => null,
      getAIIntegrationStatus: async () => ({ provider: 'zai' }),
    },
  };
  delete require.cache[ctrlPath];
  const { getAiMetrics } = require(ctrlPath);

  try {
    let statusCode = 0;
    let body = null;
    await getAiMetrics(
      {
        authTenantId: 'tenant-1',
        query: { startDate: '2026-11-01', endDate: '2026-11-15', agentKey: 'loja_a' },
        app: { locals: { store: { databaseEnabled: false } } },
      },
      {
        status(code) { statusCode = code; return this; },
        json(payload) { body = payload; return this; },
      }
    );
    assert.equal(statusCode, 200);
    assert.equal(capturedOpts.datePreset, 'custom');
    assert.equal(capturedOpts.startDate, '2026-11-01');
    assert.equal(capturedOpts.endDate, '2026-11-15');
    assert.equal(body.datePreset, 'custom');
    assert.equal(body.repliesInPeriod, 3);
  } finally {
    if (priorAiLog) require.cache[aiLogPath] = priorAiLog; else delete require.cache[aiLogPath];
    if (priorAiSvc) require.cache[aiSvcPath] = priorAiSvc; else delete require.cache[aiSvcPath];
    if (priorCtrl) require.cache[ctrlPath] = priorCtrl; else delete require.cache[ctrlPath];
  }
});
