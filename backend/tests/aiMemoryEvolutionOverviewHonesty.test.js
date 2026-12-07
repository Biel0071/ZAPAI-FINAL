const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../src/infrastructure/config/database');
const service = require('../services/aiMemoryEvolutionService');
const aiAgentService = require('../src/ai/agents/services/aiAgentService');

test('evolution overview propagates database failures instead of returning zero-valued metrics', async () => {
  const originalQuery = database.pool.query;
  database.pool.query = async () => { throw new Error('database unavailable'); };
  try {
    await assert.rejects(
      service.getOverview({ companyId: 'tenant-a' }),
      /database unavailable/
    );
  } finally {
    database.pool.query = originalQuery;
  }
});

test('evolution pipeline propagates database failures instead of returning an empty history', async () => {
  const originalQuery = database.pool.query;
  database.pool.query = async () => { throw new Error('database unavailable'); };
  try {
    await assert.rejects(
      service.listEvolutionPipeline({ companyId: 'tenant-a', agentKey: 'agent-a' }),
      /database unavailable/
    );
  } finally {
    database.pool.query = originalQuery;
  }
});

test('evolution pipeline applies the requested company and WhatsApp session scope', async () => {
  const originalQuery = database.pool.query;
  const queryCalls = [];
  database.pool.query = async (sql, params) => {
    queryCalls.push({ sql, params });
    return { rows: [] };
  };
  try {
    await service.listEvolutionPipeline({ companyId: 'tenant-a', sessionId: 'whatsapp-main' });
    assert.deepEqual(queryCalls[0].params, ['tenant-a', 'whatsapp-main']);
    assert.match(queryCalls[0].sql, /company_id = \$1/);
    assert.match(queryCalls[0].sql, /session_id = \$2/);
    const eventsQuery = queryCalls.find(({ sql }) => sql.includes('FROM ai_experience_events'));
    assert.deepEqual(eventsQuery.params, ['tenant-a', 'whatsapp-main', 60]);
    assert.match(eventsQuery.sql, /metadata->>'sessionId' = \$2/);
  } finally {
    database.pool.query = originalQuery;
  }
});

test('experience timeline returns real corrections and filters by tenant, agent, and connection', async () => {
  const originalQuery = database.pool.query;
  const originalListAgentVersions = aiAgentService.listAgentVersions;
  const queryCalls = [];
  database.pool.query = async (sql, params) => {
    queryCalls.push({ sql, params });
    if (sql.includes('FROM ai_learning_suggestions')) return { rows: [] };
    if (sql.includes('FROM ai_experience_events')) return { rows: [{
      id: 91,
      conversation_id: 'conversation-1',
      customer_utterance: 'Qual o prazo para entrega?',
      ai_reply: 'Posso verificar para você.',
      human_correction_text: 'Peça o CEP antes de informar o prazo.',
      human_intervened: true,
      feedback_rating: 'corrected',
      feedback_category: 'strategy',
      created_at: '2026-11-26T12:00:00.000Z',
    }] };
    throw new Error(`Unexpected query: ${sql}`);
  };
  aiAgentService.listAgentVersions = async () => [];
  try {
    const pipeline = await service.listEvolutionPipeline({
      companyId: 'tenant-a',
      agentKey: 'agent-a',
      sessionId: 'whatsapp-a',
    });
    const eventQuery = queryCalls.find(({ sql }) => sql.includes('FROM ai_experience_events'));
    assert.deepEqual(eventQuery.params, ['tenant-a', 'agent-a', 'whatsapp-a', 60]);
    assert.match(eventQuery.sql, /company_id = \$1/);
    assert.match(eventQuery.sql, /LOWER\(metadata->>'agentKey'\) = \$2/);
    assert.match(eventQuery.sql, /metadata->>'sessionId' = \$3/);
    assert.equal(pipeline.events.length, 1);
    assert.equal(pipeline.events[0].title, 'Correção humana registrada');
    assert.equal(pipeline.events[0].humanCorrectionText, 'Peça o CEP antes de informar o prazo.');
  } finally {
    database.pool.query = originalQuery;
    aiAgentService.listAgentVersions = originalListAgentVersions;
  }
});

test('evolution pipeline requests agent versions only for the selected WhatsApp session', async () => {
  const originalQuery = database.pool.query;
  const originalListAgentVersions = aiAgentService.listAgentVersions;
  let versionArgs;
  database.pool.query = async () => ({ rows: [] });
  aiAgentService.listAgentVersions = async (...args) => {
    versionArgs = args;
    return [];
  };
  try {
    await service.listEvolutionPipeline({
      companyId: 'tenant-a',
      agentKey: 'agent-a',
      sessionId: 'whatsapp-main',
    });
    assert.deepEqual(versionArgs, ['tenant-a', 'agent-a', 25, 'whatsapp-main']);
  } finally {
    database.pool.query = originalQuery;
    aiAgentService.listAgentVersions = originalListAgentVersions;
  }
});

test('evolution overview scopes memories and analyzed conversations to the selected connection', async () => {
  const originalQuery = database.pool.query;
  const calls = [];
  database.pool.query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM conversations')) return { rows: [{ accumulated_conversations: 4 }] };
    if (sql.includes('FROM agent_memory_nodes')) return { rows: [{ active_memories: 2 }] };
    if (sql.includes('FROM ai_learning_suggestions')) return { rows: [{}] };
    if (sql.includes('FROM ai_playbooks')) return { rows: [{}] };
    if (sql.includes('FROM ai_experience_events')) return { rows: [{ period_conversations: 3, period_experiences: 8, continued_turns: 2 }] };
    throw new Error(`Unexpected query: ${sql}`);
  };
  try {
    const overview = await service.getOverview({ companyId: 'tenant-a', agentKey: 'agent-a', sessionId: 'whatsapp-main' });
    const memories = calls.find(({ sql }) => sql.includes('FROM agent_memory_nodes'));
    const experiences = calls.find(({ sql }) => sql.includes('FROM ai_experience_events'));
    assert.deepEqual(memories.params, ['tenant-a', 'agent-a', overview.period.startIso, 'whatsapp-main']);
    assert.match(memories.sql, /session_id = \$4/);
    assert.deepEqual(experiences.params.slice(3), ['agent-a', 'whatsapp-main']);
    assert.match(experiences.sql, /COUNT\(DISTINCT conversation_id\)/);
    assert.equal(overview.periodMetrics.conversationsAnalyzed, 3);
  } finally {
    database.pool.query = originalQuery;
  }
});
