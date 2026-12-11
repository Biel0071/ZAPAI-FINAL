const test = require('node:test');
const assert = require('node:assert/strict');

function loadService({ event = null } = {}) {
  const originals = new Map();
  const queries = [];
  const replace = (name, exports) => {
    const path = require.resolve(name);
    originals.set(path, require.cache[path]);
    require.cache[path] = { exports };
  };
  replace('../src/infrastructure/config/database', {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if ((/FROM agent_learning_events e/.test(sql) && /LEFT JOIN conversations/.test(sql))
        || /SELECT id, company_id, agent_key, customer_question/.test(sql)) {
        return { rows: event ? [{ ...event, store_id: event.store_id || 'store-a' }] : [] };
      }
      if (/UPDATE agent_learning_events e/.test(sql)) return { rows: [{ id: event?.id || 1 }] };
      return { rows: [] };
    },
  });
  replace('../src/ai/agents/services/aiAgentService', {
    listAgents: async () => [],
    getAgentsSync: () => [{ key: 'camila', name: 'Camila', storeId: 'store-a', rules: '' }],
  });
  replace('../src/data/repositories/agentLearningRepository', {});
  replace('../services/ai.service', {
    testProviderConnection: async () => ({ ok: true, response: '{}' }),
    testAIConnection: async ({ message, agent }) => ({ ok: true, response: `${message} | ${agent.rules}` }),
  });
  replace('../services/aiLogService', { saveLogEntry: async () => {} });
  const target = require.resolve('../services/agentEvolutionService');
  originals.set(target, require.cache[target]);
  delete require.cache[target];
  const service = require('../services/agentEvolutionService');
  return {
    service,
    queries,
    restore() {
      for (const [path, original] of originals) {
        if (original) require.cache[path] = original;
        else delete require.cache[path];
      }
    },
  };
}

test('preview uses the tenant-scoped event and never writes learning data', async () => {
  const harness = loadService({ event: { id: 7, agent_key: 'camila', customer_question: 'Tem entrega?' } });
  try {
    const preview = await harness.service.previewLearningAnswer(7, 'Entregamos após informar o CEP.', 'faq', 'tenant-a', {});
    assert.match(preview.response, /Tem entrega\?/);
    assert.match(preview.response, /informar o CEP/);
    assert.match(harness.queries[0].sql, /id=\$1 AND company_id=\$2/);
    assert.deepEqual(harness.queries[0].params, [7, 'tenant-a']);
    assert.equal(harness.queries.length, 1);
  } finally {
    harness.restore();
  }
});

test('approval persists the selected category and answer only inside the authenticated tenant/store', async () => {
  const harness = loadService({ event: { id: 8, agent_key: 'camila', customer_question: 'Faz entrega?', store_id: 'store-a', status: 'pending' } });
  try {
    const saved = await harness.service.learnFromAnswer(8, 'Sim, após cotação pelo CEP.', {}, 'tenant-a', 'rules');
    assert.equal(saved.targetField, 'rules');
    const select = harness.queries[0];
    const write = harness.queries[1];
    assert.match(select.sql, /e\.company_id = \$2/);
    assert.deepEqual(select.params, [8, 'tenant-a']);
    assert.match(write.sql, /s\.company_id=\$2 AND s\.id=\$3/);
    assert.match(write.sql, /e\.id=\$1 AND e\.company_id=\$2/);
    assert.deepEqual(write.params.slice(0, 3), [8, 'tenant-a', 'store-a']);
    assert.equal(write.params[6], 'rules');
  } finally {
    harness.restore();
  }
});

test('preview rejects invalid categories and never modifies storage', async () => {
  const harness = loadService({ event: { id: 9, agent_key: 'camila', customer_question: 'Qual o horário?' } });
  try {
    await assert.rejects(
      harness.service.previewLearningAnswer(9, 'Segunda a sexta.', 'global', 'tenant-a', {}),
      /Categoria de conhecimento inválida/,
    );
    assert.equal(harness.queries.length, 0);
  } finally {
    harness.restore();
  }
});
