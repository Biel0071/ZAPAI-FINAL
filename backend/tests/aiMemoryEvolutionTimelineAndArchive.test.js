const test = require('node:test');
const assert = require('node:assert/strict');
const { after } = require('node:test');

const { pool, closeDatabase } = require('../src/infrastructure/config/database');
const aiMemoryEvolutionService = require('../services/aiMemoryEvolutionService');

after(async () => closeDatabase());

test('archiveMemory, 7-layer listMemories, and correlated timeline remain strictly scoped by company_id', async () => {
  const companyA = `test_mem_a_${Date.now()}`;
  const companyB = `test_mem_b_${Date.now()}`;
  const client = await pool.connect();

  try {
    const created = await aiMemoryEvolutionService.createMemory({
      companyId: companyA,
      agentKey: 'camila',
      sessionId: 's1',
      category: 'attendance_strategies',
      title: 'Confirmar cidade antes de calcular entrega',
      content: 'Perguntar cidade e bairro antes de responder estimativa.',
      actor: { username: 'admin_a' },
    });
    assert.ok(created?.id);

    // Company B cannot archive Company A's memory
    const crossArchive = await aiMemoryEvolutionService.archiveMemory({
      companyId: companyB,
      id: created.id,
      archived: true,
      actor: { username: 'admin_b' },
    });
    assert.equal(crossArchive, null);

    // Company A can archive and filter archived vs active
    const archived = await aiMemoryEvolutionService.archiveMemory({
      companyId: companyA,
      id: created.id,
      archived: true,
      actor: { username: 'admin_a' },
    });
    assert.equal(archived.status, 'archived');

    const activeList = await aiMemoryEvolutionService.listMemories({ companyId: companyA, status: 'active' });
    assert.equal(activeList.items.length, 0);

    const archivedList = await aiMemoryEvolutionService.listMemories({ companyId: companyA, status: 'archived', includeArchived: true });
    assert.equal(archivedList.items.length, 1);
    assert.equal(archivedList.items[0].memoryLayer, 'patterns');

    // Timeline returns real records scoped to company A and never leaks to company B
    const pipelineA = await aiMemoryEvolutionService.listEvolutionPipeline({ companyId: companyA, agentKey: 'camila' });
    assert.ok(Array.isArray(pipelineA.timeline));
    assert.ok(pipelineA.timeline.some((t) => t.kind === 'memory_node' && t.companyId === companyA));

    const pipelineB = await aiMemoryEvolutionService.listEvolutionPipeline({ companyId: companyB, agentKey: 'camila' });
    assert.equal(pipelineB.timeline.length, 0);
  } finally {
    await client.query(`DELETE FROM agent_memory_nodes WHERE company_id IN ($1, $2)`, [companyA, companyB]).catch(() => {});
    client.release();
  }
});
