'use strict';

require('dotenv').config();
const { pool, closeDatabase } = require('../src/infrastructure/config/database');

function parseArgs(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply');
  let companyId = 'default';
  const idx = argv.indexOf('--company');
  if (idx >= 0 && argv[idx + 1]) {
    companyId = String(argv[idx + 1]).trim() || 'default';
  } else {
    const eqArg = argv.find((a) => a.startsWith('--company='));
    if (eqArg) companyId = eqArg.split('=').slice(1).join('=').trim() || 'default';
  }
  return { apply, companyId };
}

async function listUnlinkedStores(client, companyId) {
  const res = await client.query(
    `SELECT st.id,
            st.name,
            COALESCE(p.cnt, 0)::int AS product_count
     FROM ai_stores st
     LEFT JOIN (
       SELECT store_id, COUNT(*)::int AS cnt
       FROM products
       WHERE company_id = $1 AND store_id IS NOT NULL
       GROUP BY store_id
     ) p ON p.store_id = st.id
     WHERE st.company_id = $1
       AND st.id <> 'store_vista_alegre'
       AND NOT EXISTS (
         SELECT 1 FROM session_ai_profiles sap
         WHERE sap.company_id = st.company_id AND sap.store_id = st.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM connection_attendant_assignments ca
         WHERE ca.company_id = st.company_id AND ca.store_id = st.id
       )
     ORDER BY st.created_at ASC, st.id ASC`,
    [companyId]
  );
  return res.rows || [];
}

async function cleanupUnlinkedStores(client, companyId, storeIds) {
  if (!Array.isArray(storeIds) || storeIds.length === 0) return { deletedStores: 0, deletedProducts: 0 };

  const delProducts = await client.query(
    `DELETE FROM products WHERE company_id = $1 AND store_id = ANY($2::text[])`,
    [companyId, storeIds]
  );

  // Clean known child tables referencing store_id dynamically via FKs referencing ai_stores
  const fkRes = await client.query(
    `SELECT DISTINCT tc.table_name, kcu.column_name
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu
       ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
     JOIN information_schema.constraint_column_usage ccu
       ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
     WHERE tc.constraint_type = 'FOREIGN KEY'
       AND tc.table_schema = 'public'
       AND ccu.table_name = 'ai_stores'
       AND kcu.column_name = 'store_id'`
  );

  for (const fk of fkRes.rows || []) {
    const tbl = String(fk.table_name || '').replace(/[^a-z0-9_]/gi, '');
    if (!tbl || tbl === 'ai_stores') continue;
    await client.query(
      `DELETE FROM "${tbl}" WHERE company_id = $1 AND store_id = ANY($2::text[])`,
      [companyId, storeIds]
    ).catch(() => {});
  }

  await client.query(
    `DELETE FROM store_attendant_assignments WHERE company_id = $1 AND store_id = ANY($2::text[])`,
    [companyId, storeIds]
  ).catch(() => {});

  // Clear legacy storeId references on agents in system_settings
  const settingsKey = `ai_agents_config_v2:${companyId}`;
  const setRow = (await client.query(`SELECT value FROM system_settings WHERE key = $1 FOR UPDATE`, [settingsKey])).rows[0];
  if (setRow?.value) {
    try {
      const agents = JSON.parse(setRow.value);
      if (Array.isArray(agents)) {
        const dropSet = new Set(storeIds);
        let changed = false;
        for (const agent of agents) {
          if (agent?.storeId && dropSet.has(agent.storeId)) {
            agent.storeId = null;
            changed = true;
          }
        }
        if (changed) {
          await client.query(
            `UPDATE system_settings SET value = $2, updated_at = NOW() WHERE key = $1`,
            [settingsKey, JSON.stringify(agents)]
          );
        }
      }
    } catch (_) {}
  }

  const delStores = await client.query(
    `DELETE FROM ai_stores WHERE company_id = $1 AND id = ANY($2::text[])`,
    [companyId, storeIds]
  );

  return { deletedStores: delStores.rowCount || 0, deletedProducts: delProducts.rowCount || 0 };
}

async function main() {
  const { apply, companyId } = parseArgs();
  const client = await pool.connect();
  try {
    const candidates = await listUnlinkedStores(client, companyId);
    console.log(`[cleanup_unlinked_stores] company=${companyId} mode=${apply ? 'APPLY' : 'DRY_RUN'} found=${candidates.length}`);
    for (const c of candidates) {
      console.log(`  - ${c.id} | ${c.name} | products=${c.product_count}`);
    }

    if (!apply || candidates.length === 0) {
      return;
    }

    await client.query('BEGIN');
    const summary = await cleanupUnlinkedStores(client, companyId, candidates.map((c) => c.id));
    await client.query('COMMIT');
    console.log(`[cleanup_unlinked_stores] deletedStores=${summary.deletedStores} deletedProducts=${summary.deletedProducts}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[cleanup_unlinked_stores] ERROR:', error.message || error);
    process.exitCode = 1;
  } finally {
    client.release();
    await closeDatabase();
  }
}

if (require.main === module) {
  main();
}

module.exports = { listUnlinkedStores, cleanupUnlinkedStores, parseArgs };
