'use strict';

module.exports = {
  version: '060_products_store_scoping_and_catalogs',
  description: 'Add store_id column and index to products (white-label clean schema without hardcoded store seeds)',
  async up(client) {
    await client.query(`
      ALTER TABLE products
        ADD COLUMN IF NOT EXISTS store_id VARCHAR(64);

      CREATE INDEX IF NOT EXISTS idx_products_company_store
        ON products (company_id, store_id);
    `);
  },

  async down(client) {
    await client.query(`
      DROP INDEX IF EXISTS idx_products_company_store;
      ALTER TABLE products DROP COLUMN IF EXISTS store_id;
    `);
  }
};
