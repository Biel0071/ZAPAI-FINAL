const test = require('node:test');
const assert = require('node:assert/strict');
const { inferValidatedLowRiskTone } = require('../src/ai/agents/services/aiAgentService');

test('three distinct explicit tone corrections can produce a scoped low-risk style change', () => {
  const result = inferValidatedLowRiskTone([
    { id: 11, conversation_id: 'chat-1', human_correction_text: 'Use um tom mais amigável.' },
    { id: 12, conversation_id: 'chat-2', human_correction_text: 'Use um tom mais amigável.' },
    { id: 13, conversation_id: 'chat-3', human_correction_text: 'Use um tom mais amigável.' },
  ]);
  assert.deepEqual(result, { tone: 'friendly', conversationCount: 3, eventIds: [11, 12, 13] });
});

test('repeated events from one conversation and ambiguous corrections do not qualify', () => {
  assert.equal(inferValidatedLowRiskTone([
    { id: 1, conversation_id: 'same-chat', human_correction_text: 'Mais simpática.' },
    { id: 2, conversation_id: 'same-chat', human_correction_text: 'Mais simpática.' },
    { id: 3, conversation_id: 'same-chat', human_correction_text: 'Mais simpática.' },
  ]), null);
  assert.equal(inferValidatedLowRiskTone([
    { id: 1, conversation_id: 'chat-1', human_correction_text: 'Use um tom mais amigável.' },
    { id: 2, conversation_id: 'chat-2', human_correction_text: 'Use um tom mais formal.' },
    { id: 3, conversation_id: 'chat-3', human_correction_text: 'Use um tom mais neutro.' },
  ]), null);
});
