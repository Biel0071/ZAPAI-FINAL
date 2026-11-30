/**
 * Evolutionary AI — Layer 5: Learning & Pattern Mining Engine
 *
 * Mines repetitive patterns from experience events and human interventions.
 * Generates testable playbook suggestions with statistical confidence for human approval.
 */

const { Pool } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

const connectionString = process.env.DATABASE_URL || 'postgresql://zapai:zapai_password@localhost:5432/zapai_crm';
const pool = new Pool({ connectionString });

function requireCompanyContext(companyId) {
  const cleanCompany = String(companyId ?? '').trim();
  if (!cleanCompany) {
    const error = new Error('Empresa autenticada obrigatória.');
    error.code = 'COMPANY_CONTEXT_REQUIRED';
    error.status = 401;
    throw error;
  }
  return cleanCompany;
}

class LearningEngine {
  constructor(dbPool = pool) {
    this.pool = dbPool;
  }

  /**
   * Mine tenant-scoped proposals from explicit operator corrections.
   * Every behavioral proposal requires admin approval before it becomes active.
   */
  async minePatterns({ companyId } = {}) {
    const cleanCompany = requireCompanyContext(companyId);

    try {
      // 1. Check human interventions
      const corrections = await this.pool.query(
        `SELECT customer_utterance, human_correction_text, feedback_category,
                metadata->>'agentKey' AS agent_key, metadata->>'sessionId' AS session_id,
                COUNT(DISTINCT conversation_id)::int AS freq,
                ARRAY_AGG(DISTINCT conversation_id) AS conversation_ids
         FROM ai_experience_events
         WHERE company_id = $1
           AND (feedback_rating = 'corrected' OR human_intervened = TRUE)
           AND human_correction_text IS NOT NULL AND BTRIM(human_correction_text) <> ''
           AND NULLIF(BTRIM(metadata->>'agentKey'), '') IS NOT NULL
         GROUP BY customer_utterance, human_correction_text, feedback_category,
                  metadata->>'agentKey', metadata->>'sessionId'
         HAVING COUNT(DISTINCT conversation_id) >= 1
         ORDER BY freq DESC
         LIMIT 5`,
        [cleanCompany]
      );

      // 2. If recurrent corrections found, propose a suggestion if not already proposed
      for (const row of corrections.rows) {
        if (!String(row.agent_key || '').trim()) continue;
        const snippet = (row.customer_utterance || '').substring(0, 100);
        const existing = await this.pool.query(
          `SELECT id, status, observed_frequency, evidence_items, evidence_data FROM ai_learning_suggestions
           WHERE company_id = $1 AND situation_summary ILIKE $2
             AND agent_key IS NOT DISTINCT FROM $3
             AND session_id IS NOT DISTINCT FROM $4
           LIMIT 1`,
          [cleanCompany, `%${snippet.substring(0, 40)}%`, row.agent_key || null, row.session_id || null]
        );

        const freq = Number(row.freq || 0);
        let suggId = existing.rows[0]?.id;

        if (suggId) {
          const evidenceByConversation = new Map();
          for (const item of [
            ...(Array.isArray(existing.rows[0].evidence_items) ? existing.rows[0].evidence_items : []),
            ...(row.conversation_ids || []).map((conversationId) => ({ conversationId })),
          ]) {
            const id = String(item?.conversationId || item?.id || '').trim();
            if (id) evidenceByConversation.set(id, item);
          }
          const stage = ['applied', 'rejected', 'rolled_back'].includes(existing.rows[0].status)
            ? existing.rows[0].status
            : (evidenceByConversation.size >= 2 ? 'pending_approval' : 'identified');
          await this.pool.query(
            `UPDATE ai_learning_suggestions
             SET observed_frequency = GREATEST(COALESCE(observed_frequency, 0), $2),
                 evidence_items = $3::jsonb,
                 evidence_data = COALESCE(evidence_data, '{}'::jsonb) || $4::jsonb,
                 stage = CASE WHEN stage IN ('applied', 'rejected', 'rolled_back') THEN stage ELSE $5 END,
                 updated_at = NOW()
             WHERE id = $1 AND company_id = $6`,
            [
              suggId,
              evidenceByConversation.size,
              JSON.stringify([...evidenceByConversation.values()].slice(-15)),
              JSON.stringify({ provenance: 'validated_human_correction', distinctConversations: evidenceByConversation.size }),
              stage,
              cleanCompany,
            ]
          );
        }

        if (!suggId && row.human_correction_text) {
          const insertRes = await this.pool.query(
            `INSERT INTO ai_learning_suggestions (
              company_id, agent_key, session_id, pattern_type, situation_summary, suggested_strategy,
              suggested_cta, observed_frequency, continuity_impact_pct, status, stage,
              before_behavior, after_behavior, evidence_items, evidence_data, created_at, updated_at
            ) VALUES ($1, $2, $3, 'operator_learned', $4, $5, $6, $7, 0, 'pending', $8,
                      NULL, $5, $9::jsonb, $10::jsonb, NOW(), NOW())
            RETURNING id`,
            [
              cleanCompany,
              row.agent_key || null,
              row.session_id || null,
              `Cliente pergunta: "${snippet}"`,
              `Adotar padrão corrigido pelo atendente humano: "${row.human_correction_text.substring(0, 150)}"`,
              row.human_correction_text.substring(0, 120),
              freq,
              freq >= 2 ? 'pending_approval' : 'identified',
              JSON.stringify((row.conversation_ids || []).map((conversationId) => ({ conversationId }))),
              JSON.stringify({ provenance: 'validated_human_correction', distinctConversations: freq }),
            ]
          );
          suggId = insertRes.rows[0]?.id;
        }
        // Corrections can produce proposals, never active playbooks. Only
        // explicitly scoped, repeated tone guidance is applied by aiAgentService.
      }

      // Positive operator feedback and terminal outcomes are evidence to review,
      // not permission to change an agent. Group by company-level strategy and
      // promote only after three independent conversations.
      const validatedOutcomes = await this.pool.query(
        `SELECT intent_detected, strategy_applied,
                MAX(NULLIF(BTRIM(ai_reply), '')) AS validated_reply,
                COUNT(DISTINCT conversation_id)::int AS freq,
                ARRAY_AGG(DISTINCT conversation_id) AS conversation_ids,
                ARRAY_AGG(DISTINCT id) AS event_ids
         FROM ai_experience_events
         WHERE company_id = $1
           AND COALESCE(metadata->>'provenance', '') <> 'manual_attendance'
           AND (feedback_rating = 'positive'
             OR funnel_outcome IN ('won', 'closed_won', 'converted', 'payment_confirmed', 'completed'))
           AND NULLIF(BTRIM(intent_detected), '') IS NOT NULL
           AND NULLIF(BTRIM(strategy_applied), '') IS NOT NULL
         GROUP BY intent_detected, strategy_applied
         HAVING COUNT(DISTINCT conversation_id) >= 3
         ORDER BY freq DESC
         LIMIT 5`,
        [cleanCompany]
      );

      for (const row of validatedOutcomes.rows) {
        const intent = String(row.intent_detected || 'Atendimento').trim().slice(0, 100);
        const strategy = String(row.strategy_applied || '').trim().slice(0, 100);
        const situation = `Resultado validado: ${intent} / ${strategy}`.slice(0, 240);
        const reply = String(row.validated_reply || '').trim().slice(0, 400);
        const suggestedStrategy = reply
          ? `Exemplo de resposta bem avaliada para revisão do admin: "${reply}"`
          : `Estratégia registrada em interações bem avaliadas: "${strategy}". Revisar antes de aplicar.`;
        const existing = await this.pool.query(
          `SELECT id, status, observed_frequency, evidence_items, evidence_data
           FROM ai_learning_suggestions
           WHERE company_id = $1 AND pattern_type = 'validated_outcome'
             AND situation_summary = $2 AND agent_key IS NULL AND session_id IS NULL
           LIMIT 1`,
          [cleanCompany, situation]
        );

        const evidenceByConversation = new Map();
        for (const item of [
          ...(Array.isArray(existing.rows[0]?.evidence_items) ? existing.rows[0].evidence_items : []),
          ...(row.conversation_ids || []).map((conversationId) => ({ conversationId })),
        ]) {
          const id = String(item?.conversationId || item?.id || '').trim();
          if (id) evidenceByConversation.set(id, item);
        }
        const eventIds = [...new Set([
          ...(Array.isArray(existing.rows[0]?.evidence_data?.eventIds) ? existing.rows[0].evidence_data.eventIds : []),
          ...(row.event_ids || []).map(Number).filter(Number.isFinite),
        ])];
        const current = existing.rows[0];
        const terminal = ['applied', 'rejected', 'rolled_back'].includes(current?.stage)
          || ['applied', 'rejected', 'rolled_back'].includes(current?.status);
        const stage = terminal ? (current.stage || current.status) : 'pending_approval';
        const evidenceItems = [...evidenceByConversation.values()].slice(-15);
        const evidenceData = {
          provenance: 'validated_customer_outcome',
          distinctConversations: evidenceByConversation.size,
          eventIds: eventIds.slice(-50),
        };

        if (current?.id) {
          await this.pool.query(
            `UPDATE ai_learning_suggestions
             SET observed_frequency = $2, evidence_items = $3::jsonb,
                 evidence_data = COALESCE(evidence_data, '{}'::jsonb) || $4::jsonb,
                 stage = CASE WHEN stage IN ('applied', 'rejected', 'rolled_back') THEN stage ELSE $5 END,
                 updated_at = NOW()
             WHERE id = $1 AND company_id = $6`,
            [current.id, evidenceByConversation.size, JSON.stringify(evidenceItems), JSON.stringify(evidenceData), stage, cleanCompany]
          );
        } else {
          await this.pool.query(
            `INSERT INTO ai_learning_suggestions (
              company_id, agent_key, session_id, pattern_type, situation_summary, suggested_strategy,
              suggested_cta, observed_frequency, continuity_impact_pct, status, stage,
              before_behavior, after_behavior, evidence_items, evidence_data, created_at, updated_at
            ) VALUES ($1, NULL, NULL, 'validated_outcome', $2, $3, NULL, $4, 0, 'pending',
                      'pending_approval', NULL, $3, $5::jsonb, $6::jsonb, NOW(), NOW())
            RETURNING id`,
            [cleanCompany, situation, suggestedStrategy, evidenceByConversation.size, JSON.stringify(evidenceItems), JSON.stringify(evidenceData)]
          );
        }
      }

      return { ok: true, processed: corrections.rows.length + validatedOutcomes.rows.length };
    } catch (err) {
      console.error('[LearningEngine] minePatterns error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Get all evolution metrics for the Evolution Center dashboard
   */
  async getEvolutionMetrics({ companyId } = {}) {
    const cleanCompany = requireCompanyContext(companyId);

    try {
      // Count official knowledge
      const knowCount = await this.pool.query(
        `SELECT count(*) FROM company_official_knowledge WHERE company_id = $1 AND is_active = TRUE`,
        [cleanCompany]
      );

      // Count playbooks
      const pbCount = await this.pool.query(
        `SELECT status, count(*) FROM ai_playbooks WHERE company_id = $1 GROUP BY status`,
        [cleanCompany]
      );
      let activePlaybooks = 0;
      let testingPlaybooks = 0;
      pbCount.rows.forEach(r => {
        if (r.status === 'approved') activePlaybooks += parseInt(r.count, 10);
        if (r.status === 'testing') testingPlaybooks += parseInt(r.count, 10);
      });

      // Count experience events
      const expStats = await this.pool.query(
        `SELECT count(*) as total,
                count(*) FILTER (WHERE customer_replied = TRUE) as replied,
                count(*) FILTER (WHERE human_intervened = TRUE) as corrections,
                count(*) FILTER (WHERE feedback_rating = 'positive') as positive_feedback
         FROM ai_experience_events
         WHERE company_id = $1`,
        [cleanCompany]
      );

      // Count pending suggestions
      const suggCount = await this.pool.query(
        `SELECT count(*) FROM ai_learning_suggestions WHERE company_id = $1 AND status = 'pending'`,
        [cleanCompany]
      );

      const totalExp = parseInt(expStats.rows[0]?.total || '0', 10);
      const repliedExp = parseInt(expStats.rows[0]?.replied || '0', 10);
      const correctionsExp = parseInt(expStats.rows[0]?.corrections || '0', 10);

      const responseContinuityRate = totalExp > 0 ? Math.round((repliedExp / totalExp) * 100) : null;

      let storeEvolutionAlgorithms = [];
      let aiFollowupEngine = null;
      try {
        const { STORE_EVOLUTION_ALGORITHMS } = require('../../../services/leadAnalyzer');
        const { getFollowupCronStatus } = require('../../../services/aiFollowupCron');
        const algoStats = await this.pool.query(
          `SELECT
             count(*) FILTER (WHERE funnel_stage IN ('ready_to_buy', 'negotiation') OR lead_intent = 'purchase_intent') AS fast_pix,
             count(*) FILTER (WHERE funnel_stage IN ('price_sent', 'interested') OR lead_intent IN ('price_request', 'question')) AS consultive,
             count(*) FILTER (WHERE lead_intent = 'objection' OR 'desconto' = ANY(COALESCE(tags, '{}')) OR 'ALGO-03' = ANY(COALESCE(tags, '{}')) OR last_message ILIKE '%promo%' OR last_message ILIKE '%10x%' OR last_message ILIKE '%desconto%') AS objection,
             count(*) FILTER (WHERE status = 'open' AND COALESCE(funnel_stage, '') NOT IN ('closed', 'fechamento', 'agendado', 'cancelado', 'suporte')) AS reactivation,
             count(*) FILTER (WHERE funnel_stage IN ('closed', 'fechamento', 'agendado', 'suporte') OR lead_intent IN ('payment_confirmed', 'delivery_issue')) AS post_sale,
             count(*) FILTER (WHERE ai_enabled = TRUE AND status = 'open') AS ai_active_leads,
             count(*) FILTER (WHERE 'campanha_50_leads_ia' = ANY(COALESCE(tags, '{}')) OR 'followup_ia_ativo' = ANY(COALESCE(tags, '{}'))) AS followup_monitored_leads
           FROM conversations
           WHERE company_id = $1`,
          [cleanCompany]
        );
        const row = algoStats.rows[0] || {};
        const countMap = {
          ALGO_CONVERSAO_RAPIDA_PIX: parseInt(row.fast_pix || '0', 10),
          ALGO_CONSULTIVO_TECNICO: parseInt(row.consultive || '0', 10),
          ALGO_QUEBRA_OBJECAO_VALOR: parseInt(row.objection || '0', 10),
          ALGO_REATIVACAO_RESPOSTA_RAPIDA: parseInt(row.reactivation || '0', 10),
          ALGO_POS_VENDA_PROTEGIDO: parseInt(row.post_sale || '0', 10),
        };
        storeEvolutionAlgorithms = Object.values(STORE_EVOLUTION_ALGORITHMS).map((algo) => ({
          ...algo,
          activeLeadsCount: countMap[algo.id] || 0,
        }));
        aiFollowupEngine = {
          ...getFollowupCronStatus(),
          aiActiveLeads: parseInt(row.ai_active_leads || '0', 10),
          followupMonitoredLeads: parseInt(row.followup_monitored_leads || '0', 10),
        };
      } catch (_algoErr) {}

      return {
        officialKnowledgeCount: parseInt(knowCount.rows[0]?.count || '0', 10),
        activePlaybooks,
        testingPlaybooks,
        totalExperiences: totalExp,
        humanCorrections: correctionsExp,
        pendingSuggestions: parseInt(suggCount.rows[0]?.count || '0', 10),
        responseContinuityRate,
        learningRateStatus: totalExp > 0 ? 'Interações registradas' : 'Sem dados',
        storeEvolutionAlgorithms,
        aiFollowupEngine,
      };
    } catch (err) {
      console.error('[LearningEngine] getEvolutionMetrics error:', err.message);
      throw err;
    }
  }

  /**
   * List suggestions for the UI
   */
  async listSuggestions({ companyId, status = null } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    try {
      const res = await this.pool.query(
        `SELECT id, pattern_type, situation_summary, suggested_strategy, suggested_cta,
                suggested_steps, observed_frequency, continuity_impact_pct, status, created_at
         FROM ai_learning_suggestions
         WHERE company_id = $1 AND (status = $2 OR $2 IS NULL)
         ORDER BY CASE status WHEN 'pending' THEN 1 WHEN 'testing' THEN 2 ELSE 3 END, observed_frequency DESC, id DESC`,
        [cleanCompany, status]
      );
      return res.rows.map((row) => ({
        ...row,
        proposed_strategy: row.suggested_strategy || row.proposed_strategy,
      }));
    } catch (err) {
      console.error('[LearningEngine] listSuggestions error:', err.message);
      throw err;
    }
  }

  /**
   * Apply an approved suggestion at its recorded scope; only company proposals become playbooks.
   */
  async approveSuggestion({ suggestionId, companyId, approvedBy } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    const cleanApprover = String(approvedBy ?? '').trim();
    if (!cleanApprover) {
      const error = new Error('Usuário autenticado obrigatório para aprovar uma sugestão.');
      error.code = 'ACTOR_REQUIRED';
      error.status = 401;
      throw error;
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const s = (await client.query(
        `SELECT * FROM ai_learning_suggestions WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [Number(suggestionId), cleanCompany]
      )).rows[0];
      if (!s) throw new Error('Sugestão não encontrada nesta empresa.');
      if (s.stage === 'applied' || s.status === 'approved') throw new Error('Esta sugestão já foi aplicada.');
      if (s.stage === 'rejected' || s.stage === 'rolled_back' || s.status === 'rejected') {
        throw new Error('Uma sugestão rejeitada ou revertida não pode ser aplicada.');
      }
      if (s.session_id && !s.agent_key) throw new Error('A conexão da proposta não está vinculada a um atendente.');

      let playbookId = null;
      let memoryId = null;
      if (s.agent_key) {
        const memoryService = require('../../../services/aiMemoryEvolutionService');
        const memory = await memoryService.createMemory({
          companyId: cleanCompany,
          agentKey: s.agent_key,
          sessionId: s.session_id,
          memoryScope: s.session_id ? 'session' : 'agent',
          category: 'attendance_strategies',
          title: s.situation_summary,
          content: s.after_behavior || s.suggested_strategy,
          origin: 'approved_evolution',
          sourceRole: 'human_admin',
          actor: { username: cleanApprover },
          queryFn: client.query.bind(client),
          idempotencyKey: `proposal:${s.id}`,
        });
        memoryId = memory?.id || null;
      } else {
        const slug = `pb_${s.pattern_type}_${s.id}`;
        const pbRes = await client.query(
          `INSERT INTO ai_playbooks (
            company_id, name, slug, trigger_condition, goal, steps,
            recommended_cta, confidence, continuity_boost_pct, status,
            created_by, approved_by, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0.90, $8, 'approved', 'learning_engine', $9, NOW(), NOW())
          ON CONFLICT (company_id, slug) DO UPDATE SET status = 'approved', approved_by = EXCLUDED.approved_by, updated_at = NOW()
          RETURNING id`,
          [
            cleanCompany,
            String(s.situation_summary || 'Estratégia aprovada').slice(0, 240),
            slug,
            s.pattern_type,
            s.suggested_strategy,
            JSON.stringify(s.suggested_steps || []),
            s.suggested_cta,
            Number(s.continuity_impact_pct || 0),
            cleanApprover,
          ]
        );
        playbookId = pbRes.rows[0]?.id || null;
      }

      await client.query(
        `UPDATE ai_learning_suggestions
         SET status = 'approved', stage = 'applied', proposed_playbook_id = COALESCE($1, proposed_playbook_id),
             evidence_data = COALESCE(evidence_data, '{}'::jsonb) || $5::jsonb,
             approved_by = $2, approved_at = NOW(), updated_at = NOW()
         WHERE id = $3 AND company_id = $4`,
        [playbookId, cleanApprover, Number(suggestionId), cleanCompany, JSON.stringify(memoryId ? { appliedMemoryId: memoryId } : {})]
      );
      await client.query('COMMIT');
      return { ok: true, playbookId, memoryId };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[LearningEngine] approveSuggestion error:', err.message);
      return { ok: false, error: err.message };
    } finally {
      client.release();
    }
  }

  /**
   * Test a suggestion in Sandbox (10% traffic A/B testing)
   */
  async testSuggestionSandbox({ suggestionId, companyId } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    try {
      const suggRes = await this.pool.query(
        `SELECT * FROM ai_learning_suggestions WHERE id = $1 AND company_id = $2`,
        [Number(suggestionId), cleanCompany]
      );

      if (suggRes.rows.length === 0) {
        return { ok: false, error: 'Sugestão não encontrada' };
      }

      const s = suggRes.rows[0];
      if (s.agent_key || s.session_id) {
        return { ok: false, error: 'Sandbox global indisponível para propostas vinculadas a atendente ou conexão.' };
      }
      const slug = `sandbox_${s.pattern_type}_${s.id}`;
      const name = `[SANDBOX 10%] ${s.situation_summary.substring(0, 40)}`;

      const pbRes = await this.pool.query(
        `INSERT INTO ai_playbooks (
          company_id, name, slug, trigger_condition, goal, steps,
          recommended_cta, confidence, continuity_boost_pct, status,
          created_by, approved_by, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0.75, $8, 'testing', 'sandbox_test', 'owner', NOW(), NOW())
        ON CONFLICT (company_id, slug) DO UPDATE SET status = 'testing', updated_at = NOW()
        RETURNING id`,
        [
          cleanCompany,
          name,
          slug,
          s.pattern_type,
          s.suggested_strategy,
          JSON.stringify(s.suggested_steps || []),
          s.suggested_cta,
          Number(s.continuity_impact_pct || 10.0)
        ]
      );

      await this.pool.query(
        `UPDATE ai_learning_suggestions
         SET status = 'testing', proposed_playbook_id = $1, updated_at = NOW()
         WHERE id = $2`,
        [pbRes.rows[0]?.id, Number(suggestionId)]
      );

      return { ok: true, playbookId: pbRes.rows[0]?.id };
    } catch (err) {
      console.error('[LearningEngine] testSuggestionSandbox error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Reject a suggestion
   */
  async rejectSuggestion({ suggestionId, companyId } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    try {
      await this.pool.query(
        `UPDATE ai_learning_suggestions
         SET status = 'rejected', updated_at = NOW()
         WHERE id = $1 AND company_id = $2`,
        [Number(suggestionId), cleanCompany]
      );
      return { ok: true };
    } catch (err) {
      console.error('[LearningEngine] rejectSuggestion error:', err.message);
      return { ok: false, error: err.message };
    }
  }
}

module.exports = new LearningEngine();
module.exports.LearningEngine = LearningEngine;
