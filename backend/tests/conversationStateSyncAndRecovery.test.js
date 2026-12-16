'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const syncService = require('../services/conversationStateSyncService');
const aiService = require('../services/ai.service');

test('classifyConversationOperationalState keeps AI disabled when human attendant replied recently (<= 48h)', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const twoHoursAgo = '2026-12-16T10:00:00Z';

  const result = syncService.classifyConversationOperationalState(
    {
      id: 101,
      resolved_phone: '5531999991111',
      lead_name: 'Carlos',
      funnel_stage: 'negotiation',
      last_message_at: twoHoursAgo,
    },
    [
      { from_me: false, content: 'Oi, quero fechar 50 sacos de cimento', msg_at: '2026-12-16T09:50:00Z' },
      { from_me: true, content: 'Combinado Carlos! Me manda o endereço para fechar.', msg_at: twoHoursAgo },
    ],
    { activeHumanWindowHours: 48, idleRecoveryWindowHours: 48, now }
  );

  assert.equal(result.mode, 'human_active');
  assert.equal(result.aiEnabled, false);
  assert.equal(result.isRecoveryCandidate, false);
  assert.match(result.snapshot.summary, /cimento/i);
});

test('classifyConversationOperationalState enables AI and adds idle old leads with valid phone to recovery list', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const fiveDaysAgo = '2026-12-11T10:00:00Z';

  const result = syncService.classifyConversationOperationalState(
    {
      id: 202,
      resolved_phone: '5531988882222',
      lead_name: 'Mariana Silva',
      funnel_stage: 'new_lead',
      last_message_at: fiveDaysAgo,
    },
    [
      { from_me: false, content: 'Olá, quanto tá a churrasqueira pré-moldada com entrega no Vereda?', msg_at: '2026-12-11T09:55:00Z' },
      { from_me: true, content: 'Oi Mariana! A churrasqueira está R$ 990,00 com 5% à vista ou 10x.', msg_at: fiveDaysAgo },
    ],
    { activeHumanWindowHours: 48, idleRecoveryWindowHours: 48, storeName: 'Depósito Vista Alegre', attendantName: 'Camila', now }
  );

  assert.equal(result.mode, 'recovery_candidate');
  assert.equal(result.aiEnabled, true);
  assert.equal(result.isRecoveryCandidate, true);
  assert.equal(result.resolvedPhone, '5531988882222');
  assert.equal(result.snapshot.suggestedFunnelStage, 'proposal_sent');
  assert.match(result.snapshot.summary, /churrasqueira/i);
  assert.match(result.recoveryMessage, /Mariana/);
  assert.match(result.recoveryMessage, /Camila/);
  assert.match(result.recoveryMessage, /churrasqueira/i);
});

test('compileSystemPrompt injects continuity state block even when returning customer says short greeting', () => {
  const prompt = aiService.compileSystemPrompt(
    { name: 'Camila', role: 'Especialista Comercial' },
    { id: 'store_vista_alegre', name: 'Depósito Vista Alegre', aiConfig: { memorySettings: { enabled: false } } },
    {
      message: 'oi',
      history: [],
      continuitySnapshot: {
        summary: 'Interesse: churrasqueira pré-moldada | Cliente: "Quero saber o frete para Justinópolis"',
        lastIntent: 'entrega_frete',
        suggestedFunnelStage: 'proposal_sent',
      },
    }
  );

  assert.match(prompt, /\[ESTADO ATUAL DA CONVERSA — CONTINUIDADE\]/);
  assert.match(prompt, /proposal_sent/);
  assert.match(prompt, /churrasqueira/);
  assert.match(prompt, /não repita saudações|sem recomeçar/i);
});

test('syncAllStoreConversationsAndBuildRecoveryList updates conversations, memory, and recovery campaign', async () => {
  const executedSql = [];
  const fakeDbQuery = async (sql) => {
    executedSql.push(sql);
    if (sql.includes('FROM ai_stores')) {
      return { rows: [{ id: 'store_vista_alegre', name: 'Depósito Vista Alegre', attendant_name: 'Camila Santos' }] };
    }
    if (sql.includes('FROM conversations c')) {
      return {
        rows: [
          {
            id: 1,
            company_id: 'default',
            session_id: 'main',
            status: 'open',
            funnel_stage: 'new_lead',
            lead_temperature: 'warm',
            archived: false,
            ai_enabled: true,
            summary: null,
            tags: [],
            remote_jid: '5531999990001@s.whatsapp.net',
            last_message_at: new Date().toISOString(),
            lead_name: 'Ativo Humano',
            is_blocked: false,
            resolved_phone: '5531999990001',
          },
          {
            id: 2,
            company_id: 'default',
            session_id: 'main',
            status: 'open',
            funnel_stage: 'new_lead',
            lead_temperature: 'cold',
            archived: false,
            ai_enabled: false,
            summary: null,
            tags: [],
            remote_jid: '5531999990002@s.whatsapp.net',
            last_message_at: '2026-11-20T12:00:00Z',
            lead_name: 'Lead Parado',
            is_blocked: false,
            resolved_phone: '5531999990002',
          },
        ],
      };
    }
    if (sql.includes('FROM messages m')) {
      return {
        rows: [
          { conversation_id: 1, from_me: true, content: 'Estou vendo seu pedido agora!', msg_at: new Date().toISOString() },
          { conversation_id: 2, from_me: false, content: 'Tem betoneira 400L?', msg_at: '2026-11-20T12:00:00Z' },
        ],
      };
    }
    return { rows: [] };
  };

  const summary = await syncService.syncAllStoreConversationsAndBuildRecoveryList({
    companyId: 'default',
    storeId: 'store_vista_alegre',
    sessionId: 'main',
    dbQuery: fakeDbQuery,
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.totalConversations, 2);
  assert.equal(summary.humanActiveDisabledCount, 1);
  assert.equal(summary.aiEnabledForReturningAndNewCount, 1);
  assert.equal(summary.recoveryCandidatesCount, 1);
  assert.equal(summary.campaignId, 'cmp-recuperacao-leads-store_vista_alegre');
  assert.equal(summary.campaignStatus, 'paused');
  assert.ok(executedSql.some((s) => s.includes('INSERT INTO campaigns')));
  assert.ok(executedSql.some((s) => s.includes('INSERT INTO ai_conversation_memory')));
});
