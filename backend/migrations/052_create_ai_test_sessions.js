'use strict';

module.exports = {
  version: '052_create_ai_test_sessions',
  description: 'Persist isolated AI attendant test conversations',
  async up(client) {
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_test_sessions (
        id UUID PRIMARY KEY,
        company_id VARCHAR(64) NOT NULL,
        agent_key VARCHAR(128) NOT NULL,
        session_id VARCHAR(128),
        title VARCHAR(120) NOT NULL,
        created_by VARCHAR(128),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (id, company_id)
      );

      CREATE INDEX IF NOT EXISTS idx_ai_test_sessions_owner
        ON ai_test_sessions(company_id, agent_key, session_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS ai_test_messages (
        id BIGSERIAL PRIMARY KEY,
        session_id UUID NOT NULL,
        company_id VARCHAR(64) NOT NULL,
        role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        display_time VARCHAR(40),
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (session_id, company_id)
          REFERENCES ai_test_sessions(id, company_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ai_test_messages_session
        ON ai_test_messages(company_id, session_id, id DESC);
    `);
  },
  async down(client) {
    await client.query('DROP TABLE IF EXISTS ai_test_messages CASCADE; DROP TABLE IF EXISTS ai_test_sessions CASCADE;');
  },
};
