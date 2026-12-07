'use strict';

module.exports = {
  version: '061_intelligence_workers_canary_and_memory_layers',
  description: 'Add durable intelligence job receipts, canary/evaluation rollout columns on suggestions, and 7-layer retention columns on memory nodes',
  async up(client) {
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_intelligence_job_runs (
        id BIGSERIAL PRIMARY KEY,
        company_id VARCHAR(120) NOT NULL,
        worker_name VARCHAR(80) NOT NULL,
        status VARCHAR(24) NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'dead_letter')),
        watermark_id BIGINT DEFAULT 0,
        processed_count INTEGER DEFAULT 0,
        failed_count INTEGER DEFAULT 0,
        retry_count INTEGER DEFAULT 0,
        error_message TEXT,
        metadata JSONB DEFAULT '{}'::jsonb,
        started_at TIMESTAMPTZ DEFAULT NOW(),
        finished_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_ai_intel_job_runs_lookup
        ON ai_intelligence_job_runs(company_id, worker_name, started_at DESC);
    `);

    await client.query(`
      ALTER TABLE ai_learning_suggestions
        ADD COLUMN IF NOT EXISTS risk_level VARCHAR(24) DEFAULT 'admin_required',
        ADD COLUMN IF NOT EXISTS rollout_stage VARCHAR(24) DEFAULT 'none',
        ADD COLUMN IF NOT EXISTS canary_started_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS canary_metrics JSONB DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS evaluation_report JSONB DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS rollback_reason TEXT;

      CREATE INDEX IF NOT EXISTS idx_ai_learning_rollout_lookup
        ON ai_learning_suggestions(company_id, risk_level, rollout_stage, updated_at DESC);
    `);

    await client.query(`
      ALTER TABLE agent_memory_nodes
        ADD COLUMN IF NOT EXISTS memory_layer VARCHAR(32) DEFAULT 'experience',
        ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS source_event_id BIGINT,
        ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

      UPDATE agent_memory_nodes
      SET memory_layer = CASE
        WHEN memory_layer IS NOT NULL AND memory_layer <> '' AND memory_layer <> 'experience' THEN memory_layer
        WHEN node_type IN ('conversation') THEN 'conversation'
        WHEN node_type IN ('contact', 'preference', 'habit') OR category = 'preferences' THEN 'customer'
        WHEN node_type IN ('commercial_rule', 'pricing_condition') OR category IN ('commercial_rules', 'pricing_conditions') THEN 'operational'
        WHEN node_type IN ('product', 'product_media') OR category = 'products' THEN 'products'
        WHEN node_type IN ('attendance_strategy', 'objection') OR category IN ('attendance_strategies', 'objections') THEN 'patterns'
        ELSE 'experience'
      END
      WHERE memory_layer IS NULL OR memory_layer = '';

      CREATE INDEX IF NOT EXISTS idx_agent_memory_nodes_layer
        ON agent_memory_nodes(company_id, memory_layer, status);
    `);
  },

  async down(client) {
    await client.query(`DROP INDEX IF EXISTS idx_agent_memory_nodes_layer;`);
    await client.query(`
      ALTER TABLE agent_memory_nodes
        DROP COLUMN IF EXISTS archived_at,
        DROP COLUMN IF EXISTS source_event_id,
        DROP COLUMN IF EXISTS retention_until,
        DROP COLUMN IF EXISTS memory_layer;
    `);
    await client.query(`DROP INDEX IF EXISTS idx_ai_learning_rollout_lookup;`);
    await client.query(`
      ALTER TABLE ai_learning_suggestions
        DROP COLUMN IF EXISTS rollback_reason,
        DROP COLUMN IF EXISTS evaluation_report,
        DROP COLUMN IF EXISTS canary_metrics,
        DROP COLUMN IF EXISTS canary_started_at,
        DROP COLUMN IF EXISTS rollout_stage,
        DROP COLUMN IF EXISTS risk_level;
    `);
    await client.query(`DROP INDEX IF EXISTS idx_ai_intel_job_runs_lookup;`);
    await client.query(`DROP TABLE IF EXISTS ai_intelligence_job_runs;`);
  },
};
