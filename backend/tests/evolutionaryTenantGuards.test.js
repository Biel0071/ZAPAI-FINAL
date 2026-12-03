const test = require('node:test');
const assert = require('node:assert/strict');
const { KnowledgeEngine } = require('../src/ai/evolutionary/knowledgeEngine');
const { PlaybookEngine } = require('../src/ai/evolutionary/playbookEngine');
const orchestrator = require('../src/ai/evolutionary/orchestrator');

test('knowledge, playbooks, and orchestrator require explicit company context before queries', async () => {
  let queryCount = 0;
  const engine = new KnowledgeEngine({ query: async () => { queryCount += 1; return { rows: [] }; } });
  const playbooks = new PlaybookEngine({ query: async () => { queryCount += 1; return { rows: [] }; } });

  await assert.rejects(engine.searchOfficialKnowledge(undefined, 'prazo'), /Empresa obrigatória/);
  await assert.rejects(engine.getOfficialCatalog(), /Empresa obrigatória/);
  await assert.rejects(playbooks.matchPlaybook({ message: 'frete' }), /Empresa obrigatória/);
  await assert.rejects(playbooks.listPlaybooks(), /Empresa obrigatória/);
  await assert.rejects(orchestrator.buildEvolutionaryPrompt({ message: 'frete' }), /Empresa obrigatória/);
  assert.equal(queryCount, 0);
});

test('an empty official knowledge catalog does not inject invented commercial terms', async () => {
  const engine = new KnowledgeEngine({ query: async () => ({ rows: [] }) });
  const prompt = await engine.compileOfficialKnowledgePrompt('tenant-empty', 'prazo');

  assert.match(prompt, /Nenhum item oficial cadastrado/);
  assert.match(prompt, /Não invente/);
  assert.doesNotMatch(prompt, /5%|R\$\s*500|15\s*km/);
});
