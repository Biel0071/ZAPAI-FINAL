const test = require('node:test');
const assert = require('node:assert/strict');
const migration = require('../migrations/050_update_catalog_images_to_static');

test('catalog image migration uses the PostgreSQL migration client', async () => {
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
    },
  };

  await migration.up(client);

  assert.equal(queries.length, 15);
  assert.match(queries[0].sql, /UPDATE products SET images = \$1::jsonb, updated_at = NOW\(\) WHERE code = \$2/);
  assert.deepEqual(queries[0].values, [JSON.stringify(['/assets/catalog/tijolo_8f.jpg']), 'TIJ-8F-MIL']);
});
