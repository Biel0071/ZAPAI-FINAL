'use strict';

const crypto = require('crypto');
const database = require('../config/database');
const aiMemoryEvolutionService = require('../../../services/aiMemoryEvolutionService');
const learningEngine = require('../../ai/evolutionary/learningEngine');
const aiAgentService = require('../../ai/agents/services/aiAgentService');

const MEMORY_LAYERS = Object.freeze([
  'conversation',
  'customer',
  'operational',
  'products',
  'experience',
  'patterns',
  'evolution',
]);

const RETENTION_DAYS_BY_LAYER = Object.freeze({
  conversation: 90,
  experience: 90,
  customer: 365,
  operational: 730,
  products: 730,
  patterns: 365,
  evolution: 730,
});

const LOW_RISK_PATTERN_TYPES = new Set([
  'tone_adjustment',
  'synonym_recognition',
  'followup_question_suggestion',
  'repetition_reduction',
  'context_organization',
]);

const HIGH_RISK_KEYWORDS_RE = /(pre[cç]o|\bvalor\b|r\$\s*\d|desconto|cupom|promo[cç][aã]o|frete|entrega|prazo|parcel|\bpix\b|boleto|cart[aã]o|contrato|\bmulta\b|cancelamento|reembolso|garantia|\btroca\b|devolu[cç][aã]o|\blgpd\b|\bcpf\b|\brg\b|endere[cç]o|dados pessoais|permiss[aã]o|\bacesso\b|recrutamento|\bvaga\b|sal[aá]rio|direito do consumidor|procon|identidade|personalidade|prompt do sistema)/i;

const activeLocks = new Set();
const MAX_WORKER_RETRIES = 3;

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

function getDbQuery(db) {
  if (db && typeof db.query === 'function') return db.query.bind(db);
  return database.query;
}

function getDbPool(db) {
  if (db && typeof db.connect === 'function') return db;
  return database.pool;
}

function inferMemoryLayer({ category, nodeType, explicitLayer } = {}) {
  if (explicitLayer && MEMORY_LAYERS.includes(explicitLayer)) return explicitLayer;
  if (nodeType === 'conversation') return 'conversation';
  if (nodeType === 'contact' || nodeType === 'preference' || nodeType === 'habit' || category === 'preferences') return 'customer';
  if (nodeType === 'commercial_rule' || nodeType === 'pricing_condition' || category === 'commercial_rules' || category === 'pricing_conditions') return 'operational';
  if (nodeType === 'product' || nodeType === 'product_media' || category === 'products') return 'products';
  if (nodeType === 'attendance_strategy' || nodeType === 'objection' || category === 'attendance_strategies' || category === 'objections') return 'patterns';
  if (nodeType === 'evolution_insight' || nodeType === 'agent_evolution') return 'evolution';
  return 'experience';
}

function computeRetentionUntil(layer) {
  const days = RETENTION_DAYS_BY_LAYER[layer] || 180;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function classifyProposalRisk(proposal = {}) {
  const patternType = String(proposal.pattern_type || proposal.patternType || '').trim().toLowerCase();
  const combinedText = [
    proposal.situation_summary || proposal.title || '',
    proposal.suggested_strategy || proposal.after_behavior || proposal.afterBehavior || '',
    proposal.suggested_cta || proposal.suggestedCta || '',
    proposal.feedback_category || proposal.feedbackCategory || '',
  ].join(' ');

  if (HIGH_RISK_KEYWORDS_RE.test(combinedText)) {
    return {
      riskLevel: 'admin_required',
      reason: 'Contém regra comercial, preço, entrega, pagamento, contrato, LGPD ou identidade crítica.',
    };
  }

  const freq = Number(proposal.observed_frequency || proposal.observedFrequency || 0);
  const agentKey = String(proposal.agent_key || proposal.agentKey || '').trim();
  const feedbackCat = String(proposal.evidence_data?.feedbackCategory || proposal.feedback_category || '').trim().toLowerCase();
  const isLowRiskClass = LOW_RISK_PATTERN_TYPES.has(patternType)
    || (patternType === 'operator_learned' && ['tone', 'clarity', 'synonym', 'followup'].includes(feedbackCat));

  if (!isLowRiskClass) {
    return {
      riskLevel: 'admin_required',
      reason: `Classe de mudança "${patternType || 'desconhecida'}" exige aprovação administrativa explícita.`,
    };
  }

  if (!agentKey || freq < 3) {
    return {
      riskLevel: 'admin_required',
      reason: 'Promoção automática exige atendente exato e ao menos 3 conversas distintas confirmadas.',
    };
  }

  return {
    riskLevel: 'low_risk',
    reason: 'Ajuste de baixo risco validado com escopo restrito e >= 3 evidências distintas.',
  };
}

async function getLastWatermark(runQuery, companyId, workerName) {
  const res = await runQuery(
    `SELECT COALESCE(MAX(watermark_id), 0)::bigint AS wm
     FROM ai_intelligence_job_runs
     WHERE company_id = $1 AND worker_name = $2 AND status = 'completed'`,
    [companyId, workerName]
  );
  return Number(res.rows?.[0]?.wm || 0);
}

async function recordDurableWorkerExecution(companyId, workerName, fn, { db, maxRetries = MAX_WORKER_RETRIES } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  const lockKey = `${cleanCompany}:${workerName}`;
  if (activeLocks.has(lockKey)) {
    return { ok: true, skipped: 'locked', workerName, companyId: cleanCompany };
  }

  activeLocks.add(lockKey);
  const runQuery = getDbQuery(db);
  let lastError = null;
  let attempts = 0;

  try {
    while (attempts < maxRetries) {
      attempts += 1;
      let runId = null;
      try {
        const started = await runQuery(
          `INSERT INTO ai_intelligence_job_runs (company_id, worker_name, status, retry_count, started_at)
           VALUES ($1, $2, 'running', $3, NOW())
           RETURNING id`,
          [cleanCompany, workerName, attempts - 1]
        );
        runId = started.rows?.[0]?.id || null;

        const outcome = await fn(runQuery);
        const watermarkId = Number(outcome?.watermarkId || 0);
        const processedCount = Number(outcome?.processedCount || 0);
        const failedCount = Number(outcome?.failedCount || 0);

        if (runId) {
          await runQuery(
            `UPDATE ai_intelligence_job_runs
             SET status = 'completed',
                 watermark_id = GREATEST(watermark_id, $2),
                 processed_count = $3,
                 failed_count = $4,
                 metadata = COALESCE(metadata, '{}'::jsonb) || $5::jsonb,
                 finished_at = NOW()
             WHERE id = $1 AND company_id = $6`,
            [runId, watermarkId, processedCount, failedCount, JSON.stringify(outcome?.metadata || {}), cleanCompany]
          );
        }

        return {
          ok: true,
          workerName,
          companyId: cleanCompany,
          runId,
          attempts,
          ...outcome,
        };
      } catch (err) {
        lastError = err;
        const isDeadLetter = attempts >= maxRetries;
        if (runId) {
          await runQuery(
            `UPDATE ai_intelligence_job_runs
             SET status = $2,
                 failed_count = failed_count + 1,
                 error_message = $3,
                 finished_at = NOW()
             WHERE id = $1 AND company_id = $4`,
            [runId, isDeadLetter ? 'dead_letter' : 'failed', String(err?.message || err).slice(0, 1000), cleanCompany]
          ).catch(() => {});
        }
        if (!isDeadLetter) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(200, 25 * Math.pow(2, attempts - 1))));
        }
      }
    }

    return {
      ok: false,
      deadLetter: true,
      workerName,
      companyId: cleanCompany,
      attempts,
      error: lastError?.message || 'worker_failed',
    };
  } finally {
    activeLocks.delete(lockKey);
  }
}

async function runConversationLearningWorker({ companyId, db, limit = 50 } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  return recordDurableWorkerExecution(cleanCompany, 'conversation_learning', async (runQuery) => {
    const lastWm = await getLastWatermark(runQuery, cleanCompany, 'conversation_learning');
    const expRes = await runQuery(
      `SELECT id, conversation_id, customer_utterance, intent_detected, strategy_applied,
              ai_reply, customer_replied, human_intervened, human_correction_text,
              feedback_rating, feedback_category, metadata, created_at
       FROM ai_experience_events
       WHERE company_id = $1 AND id > $2
       ORDER BY id ASC
       LIMIT $3`,
      [cleanCompany, lastWm, Math.min(100, Math.max(1, Number(limit) || 50))]
    );

    let maxId = lastWm;
    let processedCount = 0;
    let blockedCount = 0;

    for (const ev of expRes.rows || []) {
      maxId = Math.max(maxId, Number(ev.id || 0));
      const agentKey = String(ev.metadata?.agentKey || '').trim().toLowerCase();
      const sessionId = String(ev.metadata?.sessionId || '').trim() || null;
      if (!agentKey) continue;

      const rawText = ev.human_correction_text || ev.customer_utterance || '';
      const isCorrection = ev.feedback_rating === 'corrected' || Boolean(ev.human_correction_text);
      const sourceRole = isCorrection ? 'human_operator' : 'customer';
      const category = ev.feedback_category === 'objection'
        ? 'objections'
        : isCorrection
          ? 'attendance_strategies'
          : 'insights';

      const check = aiMemoryEvolutionService.sanitizeMemoryCandidate({
        category,
        title: `${ev.intent_detected || 'Atendimento'}: ${String(ev.customer_utterance || '').slice(0, 70)}`.trim(),
        content: isCorrection ? ev.human_correction_text : `${ev.customer_utterance || ''} -> ${ev.ai_reply || ''}`.trim(),
        sourceRole,
        isUntrustedCustomer: !isCorrection,
      });

      if (!check.allowed) {
        blockedCount += 1;
        continue;
      }

      if (!isCorrection && !ev.human_intervened && ev.feedback_rating !== 'positive') {
        continue;
      }

      const layer = inferMemoryLayer({ category: check.category });
      const retentionUntil = computeRetentionUntil(layer);
      const digest = crypto
        .createHash('md5')
        .update([cleanCompany, agentKey, layer, check.title, check.content].join(':'))
        .digest('hex')
        .slice(0, 16);
      const nodeKey = `mem:${layer}:${digest}`;

      await runQuery(
        `INSERT INTO agent_memory_nodes (
          company_id, agent_key, session_id, memory_scope, memory_layer, node_key, node_type, category,
          label, content, searchable_text, properties, provenance, weight, occurrences, confidence, status,
          retention_until, source_event_id, created_at, last_seen_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12::jsonb, $13::jsonb, 1, 1, $14, 'active',
          $15::timestamptz, $16, NOW(), NOW(), NOW()
        )
        ON CONFLICT (company_id, agent_key, node_key) DO UPDATE SET
          occurrences = agent_memory_nodes.occurrences + 1,
          weight = agent_memory_nodes.weight + 1,
          last_seen_at = NOW(),
          updated_at = NOW()`,
        [
          cleanCompany,
          agentKey,
          sessionId,
          sessionId ? 'session' : 'agent',
          layer,
          nodeKey,
          isCorrection ? 'attendance_strategy' : 'evolution_insight',
          check.category,
          check.title,
          check.content,
          `${check.title} ${check.content} ${layer}`,
          JSON.stringify({ sessionId, conversationId: ev.conversation_id }),
          JSON.stringify({ source: 'conversation_learning_worker', eventId: ev.id, verified: isCorrection }),
          isCorrection ? 0.85 : 0.72,
          retentionUntil,
          ev.id,
        ]
      );
      processedCount += 1;
    }

    return {
      watermarkId: maxId,
      processedCount,
      failedCount: 0,
      metadata: { scannedEvents: (expRes.rows || []).length, blockedCount },
    };
  }, { db });
}

async function runMemoryConsolidationWorker({ companyId, db } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  return recordDurableWorkerExecution(cleanCompany, 'memory_consolidation', async (runQuery) => {
    const backfillRes = await runQuery(
      `UPDATE agent_memory_nodes
       SET memory_layer = CASE
         WHEN node_type = 'conversation' THEN 'conversation'
         WHEN node_type IN ('contact', 'preference', 'habit') OR category = 'preferences' THEN 'customer'
         WHEN node_type IN ('commercial_rule', 'pricing_condition') OR category IN ('commercial_rules', 'pricing_conditions') THEN 'operational'
         WHEN node_type IN ('product', 'product_media') OR category = 'products' THEN 'products'
         WHEN node_type IN ('attendance_strategy', 'objection') OR category IN ('attendance_strategies', 'objections') THEN 'patterns'
         ELSE 'experience'
       END,
       retention_until = COALESCE(retention_until, NOW() + INTERVAL '180 days'),
       updated_at = NOW()
       WHERE id IN (
         SELECT id FROM agent_memory_nodes
         WHERE company_id = $1 AND (memory_layer IS NULL OR memory_layer = '' OR retention_until IS NULL)
         LIMIT 500
       )
       RETURNING id`,
      [cleanCompany]
    );

    // Archive expired nodes instead of deleting history (batched to avoid full-table lock/timeout)
    const archivedRes = await runQuery(
      `UPDATE agent_memory_nodes
       SET status = 'archived', archived_at = NOW(), updated_at = NOW()
       WHERE id IN (
         SELECT id FROM agent_memory_nodes
         WHERE company_id = $1
           AND COALESCE(status, 'active') = 'active'
           AND retention_until IS NOT NULL
           AND retention_until < NOW()
           AND archived_at IS NULL
         LIMIT 500
       )
       RETURNING id`,
      [cleanCompany]
    );

    return {
      watermarkId: 0,
      processedCount: (backfillRes.rows || []).length,
      failedCount: 0,
      metadata: {
        layersNormalized: (backfillRes.rows || []).length,
        expiredArchived: (archivedRes.rows || []).length,
      },
    };
  }, { db });
}

async function runPatternDiscoveryWorker({ companyId, db } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  return recordDurableWorkerExecution(cleanCompany, 'pattern_discovery', async () => {
    const res = await learningEngine.minePatterns({ companyId: cleanCompany });
    return {
      watermarkId: 0,
      processedCount: Number(res?.processed || 0),
      failedCount: res?.ok === false ? 1 : 0,
      metadata: { ok: res?.ok !== false },
    };
  }, { db });
}

async function runEvolutionEvaluationWorker({ companyId, db } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  return recordDurableWorkerExecution(cleanCompany, 'evolution_evaluation', async (runQuery) => {
    const candidatesRes = await runQuery(
      `SELECT * FROM ai_learning_suggestions
       WHERE company_id = $1
         AND COALESCE(stage, 'pending_approval') IN ('identified', 'pending_approval')
         AND COALESCE(rollout_stage, 'none') = 'none'
       ORDER BY updated_at DESC, id DESC
       LIMIT 10`,
      [cleanCompany]
    );

    let evaluatedCount = 0;
    let lowRiskCount = 0;

    for (const proposal of candidatesRes.rows || []) {
      const risk = classifyProposalRisk(proposal);

      // Pull anonymized sample utterances from the same company/agent to check regressions safely
      const sampleRes = await runQuery(
        `SELECT id, customer_utterance, ai_reply, human_intervened, customer_replied
         FROM ai_experience_events
         WHERE company_id = $1
           AND ($2::text IS NULL OR LOWER(COALESCE(metadata->>'agentKey', '')) = LOWER($2::text))
         ORDER BY id DESC
         LIMIT 5`,
        [cleanCompany, proposal.agent_key || null]
      );

      const candidateText = String(proposal.after_behavior || proposal.suggested_strategy || '').trim();
      const injectionCheck = aiMemoryEvolutionService.sanitizeMemoryCandidate({
        category: 'attendance_strategies',
        title: proposal.situation_summary || '',
        content: candidateText,
        sourceRole: 'human_admin',
      });

      const samples = sampleRes.rows || [];
      const baselineReplied = samples.filter((s) => s.customer_replied).length;
      const baselineInterventions = samples.filter((s) => s.human_intervened).length;
      const passedSafety = Boolean(injectionCheck.allowed && candidateText.length >= 8 && candidateText.length <= 1200);

      const report = {
        evaluatedAt: new Date().toISOString(),
        sampleCount: samples.length,
        anonymizedEventIds: samples.map((s) => s.id),
        baselineRepliedCount: baselineReplied,
        baselineHumanInterventions: baselineInterventions,
        passedSafety,
        riskReason: risk.reason,
      };

      const nextRolloutStage = passedSafety ? 'evaluated' : 'none';
      if (risk.riskLevel === 'low_risk' && passedSafety) lowRiskCount += 1;

      await runQuery(
        `UPDATE ai_learning_suggestions
         SET risk_level = $2,
             rollout_stage = $3,
             evaluation_report = $4::jsonb,
             updated_at = NOW()
         WHERE id = $1 AND company_id = $5`,
        [proposal.id, risk.riskLevel, nextRolloutStage, JSON.stringify(report), cleanCompany]
      );
      evaluatedCount += 1;
    }

    return {
      watermarkId: 0,
      processedCount: evaluatedCount,
      failedCount: 0,
      metadata: { evaluatedCount, lowRiskCount },
    };
  }, { db });
}

async function runAgentPromotionCanaryWorker({ companyId, db, canaryMinTurnsForGraduate = 5 } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  return recordDurableWorkerExecution(cleanCompany, 'agent_promotion_canary', async (runQuery) => {
    const pool = getDbPool(db);
    let promotedToCanary = 0;
    let graduated = 0;
    let rolledBack = 0;

    // 1. Monitor active canaries first
    const activeCanaries = await runQuery(
      `SELECT * FROM ai_learning_suggestions
       WHERE company_id = $1
         AND rollout_stage = 'canary'
       ORDER BY canary_started_at ASC NULLS LAST
       LIMIT 10`,
      [cleanCompany]
    );

    for (const canary of activeCanaries.rows || []) {
      const since = canary.canary_started_at || canary.updated_at || new Date().toISOString();
      const postRes = await runQuery(
        `SELECT
           COUNT(*)::int AS total_turns,
           COUNT(*) FILTER (WHERE human_intervened = TRUE OR feedback_rating IN ('negative', 'corrected'))::int AS bad_turns,
           COUNT(*) FILTER (WHERE customer_replied = TRUE OR feedback_rating = 'positive')::int AS good_turns
         FROM ai_experience_events
         WHERE company_id = $1
           AND created_at >= $2::timestamptz
           AND ($3::text IS NULL OR LOWER(COALESCE(metadata->>'agentKey', '')) = LOWER($3::text))`,
        [cleanCompany, since, canary.agent_key || null]
      );
      const post = postRes.rows?.[0] || { total_turns: 0, bad_turns: 0, good_turns: 0 };
      const totalTurns = Number(post.total_turns || 0);
      const badTurns = Number(post.bad_turns || 0);
      const goodTurns = Number(post.good_turns || 0);

      const baseSamples = Math.max(1, Number(canary.evaluation_report?.sampleCount || 1));
      const baseInterventions = Number(canary.evaluation_report?.baselineHumanInterventions || 0);
      const baselineBadRate = baseInterventions / baseSamples;
      const postBadRate = totalTurns > 0 ? badTurns / totalTurns : 0;

      const regressionDetected = totalTurns >= 1 && (
        (totalTurns >= 3 && postBadRate >= baselineBadRate + 0.15)
        || (badTurns >= 2 && goodTurns === 0)
      );

      const metrics = {
        checkedAt: new Date().toISOString(),
        postTotalTurns: totalTurns,
        postBadTurns: badTurns,
        postGoodTurns: goodTurns,
        baselineBadRate: Number(baselineBadRate.toFixed(3)),
        postBadRate: Number(postBadRate.toFixed(3)),
      };

      if (regressionDetected) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          if (canary.agent_key && canary.session_id) {
            await client.query(
              `INSERT INTO ai_agent_versions (company_id, session_id, agent_key, snapshot, evidence, reason, created_by)
               VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 'auto_rollback_regression', 'auto_canary_monitor')`,
              [
                cleanCompany,
                canary.session_id,
                canary.agent_key,
                JSON.stringify(canary.before_behavior ? { guidance: canary.before_behavior } : { restored: true }),
                JSON.stringify({ proposalId: canary.id, metrics }),
              ]
            );
          }
          const appliedMemId = Number(canary.evidence_data?.appliedMemoryId || 0);
          if (appliedMemId > 0) {
            await client.query(
              `UPDATE agent_memory_nodes SET status = 'archived', archived_at = NOW(), updated_at = NOW() WHERE id = $1 AND company_id = $2`,
              [appliedMemId, cleanCompany]
            );
          }
          await client.query(
            `UPDATE ai_learning_suggestions
             SET stage = 'rolled_back',
                 rollout_stage = 'rolled_back',
                 status = 'rejected',
                 canary_metrics = $2::jsonb,
                 rollback_reason = $3,
                 rolled_back_at = NOW(),
                 updated_at = NOW()
             WHERE id = $1 AND company_id = $4`,
            [
              canary.id,
              JSON.stringify(metrics),
              `Regressão detectada em canário (badRate ${metrics.postBadRate} vs baseline ${metrics.baselineBadRate}).`,
              cleanCompany,
            ]
          );
          await client.query('COMMIT');
          rolledBack += 1;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      } else if (totalTurns >= canaryMinTurnsForGraduate && goodTurns >= 1 && postBadRate <= baselineBadRate + 0.05) {
        await runQuery(
          `UPDATE ai_learning_suggestions
           SET stage = 'applied',
               rollout_stage = 'active',
               status = 'approved',
               approved_by = COALESCE(NULLIF(approved_by, ''), 'auto_canary_monitor'),
               approved_at = COALESCE(approved_at, NOW()),
               canary_metrics = $2::jsonb,
               updated_at = NOW()
           WHERE id = $1 AND company_id = $3`,
          [canary.id, JSON.stringify(metrics), cleanCompany]
        );
        graduated += 1;
      } else {
        await runQuery(
          `UPDATE ai_learning_suggestions SET canary_metrics = $2::jsonb, updated_at = NOW() WHERE id = $1 AND company_id = $3`,
          [canary.id, JSON.stringify(metrics), cleanCompany]
        );
      }
    }

    // 2. Promote newly evaluated low-risk proposals into canary (never admin_required)
    const eligibleRes = await runQuery(
      `SELECT * FROM ai_learning_suggestions
       WHERE company_id = $1
         AND risk_level = 'low_risk'
         AND rollout_stage = 'evaluated'
         AND COALESCE(evaluation_report->>'passedSafety', 'false') = 'true'
         AND NULLIF(BTRIM(agent_key), '') IS NOT NULL
         AND COALESCE(observed_frequency, 0) >= 3
       ORDER BY observed_frequency DESC, id ASC
       LIMIT 3`,
      [cleanCompany]
    );

    for (const item of eligibleRes.rows || []) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const mem = await aiMemoryEvolutionService.createMemory({
          companyId: cleanCompany,
          agentKey: item.agent_key,
          sessionId: item.session_id || null,
          memoryScope: item.session_id ? 'session' : 'agent',
          category: 'attendance_strategies',
          title: item.situation_summary,
          content: item.after_behavior || item.suggested_strategy,
          origin: 'canary_evolution',
          sourceRole: 'human_admin',
          actor: { username: 'auto_canary_monitor' },
          queryFn: client.query.bind(client),
          idempotencyKey: `canary:${item.id}`,
        });

        const verRes = await client.query(
          `INSERT INTO ai_agent_versions (company_id, session_id, agent_key, snapshot, evidence, reason, created_by)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 'canary_auto', 'auto_canary_monitor')
           RETURNING id`,
          [
            cleanCompany,
            item.session_id || 'company',
            item.agent_key,
            JSON.stringify({ guidance: item.after_behavior || item.suggested_strategy, preservesBasePrompt: true }),
            JSON.stringify({ proposalId: item.id, evaluation: item.evaluation_report || {} }),
          ]
        );

        await client.query(
          `UPDATE ai_learning_suggestions
           SET stage = 'testing',
               rollout_stage = 'canary',
               canary_started_at = NOW(),
               applied_version_id = COALESCE($2, applied_version_id),
               evidence_data = COALESCE(evidence_data, '{}'::jsonb) || $3::jsonb,
               updated_at = NOW()
           WHERE id = $1 AND company_id = $4`,
          [
            item.id,
            verRes.rows?.[0]?.id || null,
            JSON.stringify({ appliedMemoryId: mem?.id || null }),
            cleanCompany,
          ]
        );
        await client.query('COMMIT');
        promotedToCanary += 1;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    return {
      watermarkId: 0,
      processedCount: promotedToCanary + graduated + rolledBack,
      failedCount: 0,
      metadata: { promotedToCanary, graduated, rolledBack },
    };
  }, { db });
}

async function runTenantIntelligenceCycle({ companyId, db } = {}) {
  const cleanCompany = requireCompanyContext(companyId);
  const learning = await runConversationLearningWorker({ companyId: cleanCompany, db });
  const consolidation = await runMemoryConsolidationWorker({ companyId: cleanCompany, db });
  const discovery = await runPatternDiscoveryWorker({ companyId: cleanCompany, db });
  const evaluation = await runEvolutionEvaluationWorker({ companyId: cleanCompany, db });
  const canary = await runAgentPromotionCanaryWorker({ companyId: cleanCompany, db });
  return {
    ok: learning.ok && consolidation.ok && discovery.ok && evaluation.ok && canary.ok,
    companyId: cleanCompany,
    steps: { learning, consolidation, discovery, evaluation, canary },
  };
}

async function runAllCompaniesIntelligenceCycle({ db } = {}) {
  const runQuery = getDbQuery(db);
  const res = await runQuery(`
    SELECT DISTINCT company_id
    FROM conversations
    WHERE company_id IS NOT NULL AND BTRIM(company_id) <> ''
  `);
  const companies = [...new Set((res.rows || []).map((r) => String(r.company_id || '').trim()).filter(Boolean))];
  const results = [];
  for (const companyId of companies) {
    results.push(await runTenantIntelligenceCycle({ companyId, db }));
  }
  return { ok: true, companies: companies.length, results };
}

function registerIntelligenceWorkers(workerSupervisor, options = {}) {
  if (!workerSupervisor || typeof workerSupervisor.registerWorker !== 'function') return false;
  const intervalMs = Math.max(60_000, Number(options.intervalMs || 10 * 60_000));
  workerSupervisor.registerWorker(
    'intelligence_pipeline',
    async () => {
      await runAllCompaniesIntelligenceCycle({ db: options.db });
    },
    intervalMs,
    { runImmediately: false }
  );
  if (typeof workerSupervisor.startWorker === 'function') {
    workerSupervisor.startWorker('intelligence_pipeline');
  }
  return true;
}

module.exports = {
  MEMORY_LAYERS,
  classifyProposalRisk,
  inferMemoryLayer,
  computeRetentionUntil,
  runConversationLearningWorker,
  runMemoryConsolidationWorker,
  runPatternDiscoveryWorker,
  runEvolutionEvaluationWorker,
  runAgentPromotionCanaryWorker,
  runTenantIntelligenceCycle,
  runAllCompaniesIntelligenceCycle,
  registerIntelligenceWorkers,
};
