'use strict';

module.exports = {
  version: '062_whatsapp_store_ownership_and_activation',
  description: 'Add per-WhatsApp ai_active toggle on connection_attendant_assignments and owner_user_id on sessions',
  async up(client) {
    await client.query(`
      ALTER TABLE connection_attendant_assignments
        ADD COLUMN IF NOT EXISTS ai_active BOOLEAN NOT NULL DEFAULT true;

      ALTER TABLE sessions
        ADD COLUMN IF NOT EXISTS owner_user_id INTEGER NULL;

      CREATE INDEX IF NOT EXISTS idx_sessions_owner
        ON sessions (company_id, owner_user_id);

      UPDATE connection_attendant_assignments ca
      SET ai_active = COALESCE(da.active, true)
      FROM digital_attendants da
      WHERE da.company_id = ca.company_id
        AND da.id = ca.attendant_id;
    `);
  },

  async down(client) {
    await client.query(`
      DROP INDEX IF EXISTS idx_sessions_owner;
      ALTER TABLE sessions DROP COLUMN IF EXISTS owner_user_id;
      ALTER TABLE connection_attendant_assignments DROP COLUMN IF EXISTS ai_active;
    `);
  },
};
