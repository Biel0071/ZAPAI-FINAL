module.exports = {
  version: '056_runtime_schema_compatibility',
  description: 'Add persisted AI reactivation and cluster status fields used by the runtime',
  async up(client) {
    await client.query(`
      ALTER TABLE conversations
        ADD COLUMN IF NOT EXISTS ai_reactivate_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_conversations_ai_reactivate_at
        ON conversations (ai_reactivate_at)
        WHERE ai_reactivate_at IS NOT NULL;

      ALTER TABLE IF EXISTS nodes
        ADD COLUMN IF NOT EXISTS services JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE IF EXISTS deployments
        ADD COLUMN IF NOT EXISTS deployment_type VARCHAR(50) NOT NULL DEFAULT 'deploy';
    `);
  },
};
