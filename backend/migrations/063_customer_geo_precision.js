'use strict';

module.exports = {
  version: '063_customer_geo_precision',
  description: 'Add progressive customer geolocation columns (DDD -> City -> CEP -> Street) on conversations and geo_location_cache table',
  async up(client) {
    await client.query(`
      ALTER TABLE conversations
        ADD COLUMN IF NOT EXISTS geo_lat DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS geo_lng DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS geo_precision VARCHAR(24),
        ADD COLUMN IF NOT EXISTS geo_city VARCHAR(120),
        ADD COLUMN IF NOT EXISTS geo_state VARCHAR(8),
        ADD COLUMN IF NOT EXISTS geo_cep VARCHAR(16),
        ADD COLUMN IF NOT EXISTS geo_neighborhood VARCHAR(120),
        ADD COLUMN IF NOT EXISTS geo_street VARCHAR(255),
        ADD COLUMN IF NOT EXISTS geo_source VARCHAR(40),
        ADD COLUMN IF NOT EXISTS geo_updated_at TIMESTAMPTZ;

      CREATE INDEX IF NOT EXISTS idx_conversations_company_geo_precision
        ON conversations (company_id, geo_precision);

      CREATE TABLE IF NOT EXISTS geo_location_cache (
        cache_key TEXT PRIMARY KEY,
        cep VARCHAR(16),
        street VARCHAR(255),
        neighborhood VARCHAR(120),
        city VARCHAR(120),
        state VARCHAR(8),
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        precision VARCHAR(24),
        source VARCHAR(40),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  },

  async down(client) {
    await client.query(`
      DROP INDEX IF EXISTS idx_conversations_company_geo_precision;
      ALTER TABLE conversations
        DROP COLUMN IF EXISTS geo_updated_at,
        DROP COLUMN IF EXISTS geo_source,
        DROP COLUMN IF EXISTS geo_street,
        DROP COLUMN IF EXISTS geo_neighborhood,
        DROP COLUMN IF EXISTS geo_cep,
        DROP COLUMN IF EXISTS geo_state,
        DROP COLUMN IF EXISTS geo_city,
        DROP COLUMN IF EXISTS geo_precision,
        DROP COLUMN IF EXISTS geo_lng,
        DROP COLUMN IF EXISTS geo_lat;
      DROP TABLE IF EXISTS geo_location_cache;
    `);
  },
};
