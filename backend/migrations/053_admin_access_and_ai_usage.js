module.exports = {
  version: '053_admin_access_and_ai_usage',
  description: 'Persist master-admin invitations, user permissions, and attributable AI usage/pricing',
  up: async (client) => {
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;

      ALTER TABLE ai_logs ADD COLUMN IF NOT EXISTS company_id VARCHAR(100);
      ALTER TABLE ai_logs ADD COLUMN IF NOT EXISTS user_id VARCHAR(100);
      ALTER TABLE ai_logs ADD COLUMN IF NOT EXISTS function_name VARCHAR(100) NOT NULL DEFAULT 'customer_reply';
      ALTER TABLE ai_logs ADD COLUMN IF NOT EXISTS algorithm_name VARCHAR(100);
      UPDATE ai_logs a SET company_id=c.company_id
        FROM conversations c
       WHERE a.company_id IS NULL AND c.id::text=a.conversation_id AND c.session_id=a.session_id;
      CREATE INDEX IF NOT EXISTS idx_ai_logs_usage_scope ON ai_logs(company_id, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_logs_usage_user ON ai_logs(company_id, user_id, timestamp DESC);

      CREATE TABLE IF NOT EXISTS admin_user_invites (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tenant_id VARCHAR(100) NOT NULL,
        token_hash CHAR(64) NOT NULL UNIQUE,
        created_by VARCHAR(128) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_admin_user_invites_user ON admin_user_invites(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_model_pricing (
        provider VARCHAR(80) NOT NULL,
        model VARCHAR(160) NOT NULL,
        input_usd_per_million NUMERIC(12,6) NOT NULL CHECK(input_usd_per_million >= 0),
        output_usd_per_million NUMERIC(12,6) NOT NULL CHECK(output_usd_per_million >= 0),
        updated_by VARCHAR(128) NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY(provider, model)
      );
    `);
  },
  down: async (client) => {
    await client.query(`
      DROP TABLE IF EXISTS ai_model_pricing;
      DROP TABLE IF EXISTS admin_user_invites;
      DROP INDEX IF EXISTS idx_ai_logs_usage_user;
      DROP INDEX IF EXISTS idx_ai_logs_usage_scope;
      ALTER TABLE ai_logs DROP COLUMN IF EXISTS algorithm_name;
      ALTER TABLE ai_logs DROP COLUMN IF EXISTS function_name;
      ALTER TABLE ai_logs DROP COLUMN IF EXISTS user_id;
      ALTER TABLE ai_logs DROP COLUMN IF EXISTS company_id;
      ALTER TABLE users DROP COLUMN IF EXISTS permissions;
    `);
  },
};
