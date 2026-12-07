const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function loadWithDatabaseGuard(request, parent, isMain) {
  if (request === '../src/infrastructure/config/database' && parent?.filename?.endsWith('conversationEvolutionService.js')) {
    return { query: async () => { throw new Error('database must not be queried without company context'); } };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const evolution = require('../services/conversationEvolutionService');
Module._load = originalLoad;
const { closeDatabase } = require('../src/infrastructure/config/database');

test.after(async () => closeDatabase());

test('agent evolution profile requires company context before database access', async () => {
  await assert.rejects(evolution.getAgentEvolutionProfile('ana'), /Empresa obrigatória/);
});

test('conversation scoring and reporting require company context before database access', async () => {
  await assert.rejects(evolution.scoreConversationAndPersist(10), /Empresa obrigatória/);
  await assert.rejects(evolution.sweepRecentConversations({}), /Empresa obrigatória/);
  await assert.rejects(evolution.getConversationScores({}), /Empresa obrigatória/);
});
