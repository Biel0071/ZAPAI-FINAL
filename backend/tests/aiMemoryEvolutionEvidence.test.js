const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../src/infrastructure/config/database');
const service = require('../services/aiMemoryEvolutionService');

test.after(async () => database.closeDatabase());

test('repeated evidence from the same conversation does not increase confirmation count', async () => {
  const originalQuery = database.pool.query;
  const existing = {
    id: 12,
    observed_frequency: 2,
    agent_key: 'agent-a',
    session_id: 'whatsapp-a',
    stage: 'identified',
    evidence_items: [{ conversationId: 'conversation-1' }, { conversationId: 'conversation-2' }],
    evidence_data: { conversationIds: ['conversation-1', 'conversation-2'] },
  };
  let updateParams;
  database.pool.query = async (sql, params) => {
    if (sql.includes('SELECT * FROM ai_learning_suggestions')) {
      assert.match(sql, /agent_key IS NOT DISTINCT FROM \$4/);
      assert.match(sql, /session_id IS NOT DISTINCT FROM \$5/);
      assert.deepEqual(params, ['tenant-a', 'tone', 'Adotar resposta cordial', 'agent-a', 'whatsapp-a']);
      return { rows: [existing] };
    }
    if (sql.includes('UPDATE ai_learning_suggestions')) {
      updateParams = params;
      return { rows: [{ id: 12, observed_frequency: params[1] }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  };

  try {
    const result = await service.proposeEvolutionLearning({
      companyId: 'tenant-a',
      agentKey: 'agent-a',
      sessionId: 'whatsapp-a',
      patternType: 'tone',
      title: 'Adotar resposta cordial',
      afterBehavior: 'Use tom mais cordial.',
      evidenceItems: [{ conversationId: 'conversation-1' }],
    });
    assert.equal(result.ok, true);
    assert.equal(updateParams[1], 2);
    assert.equal(updateParams[7], 'tenant-a');
    assert.equal(JSON.parse(updateParams[5]).distinctConversations, 2);
  } finally {
    database.pool.query = originalQuery;
  }
});

test('learning without a conversation-linked evidence item is not persisted', async () => {
  const result = await service.proposeEvolutionLearning({
    companyId: 'tenant-a',
    title: 'Sem evidência',
    afterBehavior: 'Conteúdo sem conversa.',
  });
  assert.equal(result.ok, false);
  assert.equal(result.blocked, true);
});

test('memory and evolution service methods reject missing company context before any query', async () => {
  const originalQuery = database.pool.query;
  let queryCount = 0;
  database.pool.query = async () => {
    queryCount += 1;
    return { rows: [] };
  };
  const calls = [
    () => service.listMemories(),
    () => service.createMemory({ title: 'Memória', content: 'Sem empresa' }),
    () => service.updateMemory({ id: 1 }),
    () => service.deleteMemory({ id: 1 }),
    () => service.proposeEvolutionLearning({ title: 'Padrão', afterBehavior: 'Comportamento' }),
    () => service.listEvolutionPipeline(),
    () => service.approveProposal({ proposalId: 1 }),
    () => service.rejectProposal({ proposalId: 1 }),
    () => service.rollbackProposal({ proposalId: 1 }),
    () => service.getOverview(),
    () => service.getResultsAndConversations(),
    () => service.explainConversation({ conversationId: 'conversation-a' }),
  ];

  try {
    for (const call of calls) {
      await assert.rejects(call(), { code: 'COMPANY_CONTEXT_REQUIRED' });
    }
    assert.equal(queryCount, 0);
  } finally {
    database.pool.query = originalQuery;
  }
});

test('memory category counts share the selected company, attendant and WhatsApp connection scope', async () => {
  const originalQuery = database.pool.query;
  const calls = [];
  database.pool.query = async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [] };
  };
  try {
    await service.listMemories({ companyId: 'tenant-a', agentKey: 'agent-a', sessionId: 'whatsapp-a' });
    const categoryCounts = calls.find(({ sql }) => sql.includes('GROUP BY cat'));
    assert.deepEqual(categoryCounts.params, ['tenant-a', 'agent-a', 'whatsapp-a']);
    assert.match(categoryCounts.sql, /LOWER\(agent_key\) = \$2/);
    assert.match(categoryCounts.sql, /session_id = \$3/);
  } finally {
    database.pool.query = originalQuery;
  }
});

test('session memories for the same attendant and content use distinct persistent keys', async () => {
  const nodeKeys = [];
  const queryFn = async (_sql, params) => {
    nodeKeys.push(params[4]);
    return { rows: [{ id: nodeKeys.length }] };
  };
  for (const sessionId of ['whatsapp-a', 'whatsapp-b']) {
    await service.createMemory({
      companyId: 'tenant-a',
      agentKey: 'agent-a',
      sessionId,
      memoryScope: 'session',
      category: 'attendance_strategies',
      title: 'Tom de atendimento',
      content: 'Use um tom mais amigável.',
      queryFn,
    });
  }
  assert.notEqual(nodeKeys[0], nodeKeys[1]);
});

test('approved proposals use separate memory keys so rollback cannot disable an older matching memory', async () => {
  const nodeKeys = [];
  const queryFn = async (_sql, params) => {
    nodeKeys.push(params[4]);
    return { rows: [{ id: nodeKeys.length }] };
  };
  for (const idempotencyKey of ['proposal:91', 'proposal:92']) {
    await service.createMemory({
      companyId: 'tenant-a',
      agentKey: 'agent-a',
      sessionId: 'whatsapp-a',
      memoryScope: 'session',
      category: 'attendance_strategies',
      title: 'Adotar resposta cordial',
      content: 'Use um tom cordial.',
      origin: 'approved_evolution',
      idempotencyKey,
      queryFn,
    });
  }
  assert.notEqual(nodeKeys[0], nodeKeys[1]);
});

test('approved evolution records its exact memory id and rollback disables only that memory', async () => {
  const originalConnect = database.pool.connect;
  const originalQuery = database.pool.query;
  const proposal = {
    id: 91,
    company_id: 'tenant-a',
    agent_key: 'agent-a',
    session_id: 'whatsapp-a',
    pattern_type: 'tone',
    situation_summary: 'Adotar resposta cordial',
    suggested_strategy: 'Use um tom cordial.',
    after_behavior: 'Use um tom cordial.',
    stage: 'pending_approval',
    status: 'pending',
    evidence_data: { provenance: 'validated_human_correction' },
  };
  let approvalEvidence;
  const client = {
    async query(sql, params) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('SELECT * FROM ai_learning_suggestions')) return { rows: [proposal] };
      if (sql.includes('INSERT INTO agent_memory_nodes')) return { rows: [{ id: 912 }] };
      if (sql.includes('UPDATE ai_learning_suggestions')) {
        assert.match(sql, /evidence_data = COALESCE\(evidence_data, '\{\}'::jsonb\) \|\| \$5::jsonb/);
        approvalEvidence = JSON.parse(params[4]);
        return { rows: [{ ...proposal, stage: 'applied', status: 'approved', evidence_data: { ...proposal.evidence_data, ...approvalEvidence } }] };
      }
      if (sql.includes('INSERT INTO agent_evolution_log')) return { rows: [] };
      throw new Error('Unexpected transaction query: ' + sql);
    },
    release() {},
  };

  try {
    database.pool.connect = async () => client;
    const approved = await service.approveProposal({
      companyId: 'tenant-a',
      proposalId: proposal.id,
      actor: { username: 'admin-a' },
    });
    assert.deepEqual(approvalEvidence, { appliedMemoryId: 912 });
    assert.equal(approved.evidence_data.appliedMemoryId, 912);

    const rollbackCalls = [];
    database.pool.query = async (sql, params) => {
      rollbackCalls.push({ sql, params });
      if (sql.includes('SELECT * FROM ai_learning_suggestions')) {
        return { rows: [{ ...approved, evidence_data: { ...approved.evidence_data, appliedMemoryId: 912 } }] };
      }
      if (sql.includes('UPDATE ai_learning_suggestions')) return { rows: [{ ...approved, stage: 'rolled_back' }] };
      return { rows: [] };
    };
    await service.rollbackProposal({ companyId: 'tenant-a', proposalId: proposal.id });

    const memoryUpdate = rollbackCalls.find(({ sql }) => sql.includes('UPDATE agent_memory_nodes'));
    assert.match(memoryUpdate.sql, /WHERE id = \$1 AND company_id = \$2/);
    assert.deepEqual(memoryUpdate.params, [912, 'tenant-a', 'agent-a', 'whatsapp-a']);
    assert.doesNotMatch(memoryUpdate.sql, /AND label =/);
  } finally {
    database.pool.connect = originalConnect;
    database.pool.query = originalQuery;
  }
});
