module.exports = {
  version: '055_contact_messaging_consents',
  description: 'Persist tenant-scoped WhatsApp messaging consent and opt-outs',
  up: async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS contact_messaging_consents (
        company_id VARCHAR(64) NOT NULL,
        phone TEXT NOT NULL,
        consent_status TEXT NOT NULL CHECK (consent_status IN ('opted_in', 'opted_out')),
        source VARCHAR(120) NOT NULL,
        evidence TEXT,
        updated_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (company_id, phone)
      );
      CREATE INDEX IF NOT EXISTS idx_messaging_consent_company_status
        ON contact_messaging_consents (company_id, consent_status, updated_at DESC);
    `);
  },
  down: async (client) => {
    await client.query(`DROP TABLE IF EXISTS contact_messaging_consents`);
  },
};
