/**
 * Background Worker — Continuous Human Attendance & Evolution Worker
 * Periodically mines new human operator responses to continuously level up the AI agent.
 */

const humanAttendanceLearner = require('../../ai/evolutionary/humanAttendanceLearner');

const runningCompanies = new Set();

function getEligibleCompanies(rows) {
  return [...new Set((Array.isArray(rows) ? rows : [])
    .map((row) => String(row?.company_id || '').trim())
    .filter(Boolean))];
}

async function processHumanAttendanceLearning(companyId, { learner = humanAttendanceLearner, logger = console } = {}) {
  const cleanCompanyId = String(companyId || '').trim();
  if (!cleanCompanyId) return { ok: false, skipped: 'missing_company' };
  if (runningCompanies.has(cleanCompanyId)) return { ok: true, skipped: 'already_running' };
  runningCompanies.add(cleanCompanyId);

  try {
    const result = await learner.mineAndEvolveFromManualAttendance({
      companyId: cleanCompanyId,
      limit: 100,
    });

    if (result && result.newSamplesLearned > 0) {
      logger.log(`[HUMAN-ATTENDANCE-WORKER] Empresa ${cleanCompanyId}: +${result.newSamplesLearned} referências humanas registradas.`);
    }
    return result || { ok: true, newSamplesLearned: 0 };
  } catch (err) {
    logger.error(`[HUMAN-ATTENDANCE-WORKER] Empresa ${cleanCompanyId}: falha no ciclo:`, err.message);
    return { ok: false, reason: 'company_learning_failed' };
  } finally {
    runningCompanies.delete(cleanCompanyId);
  }
}

async function runHumanAttendanceLearningCycle({ queryFn, learner = humanAttendanceLearner, logger = console } = {}) {
  const runQuery = queryFn || require('../config/database').query;
  try {
    const result = await runQuery(`
      SELECT DISTINCT company_id
      FROM conversations
      WHERE company_id IS NOT NULL AND BTRIM(company_id) <> ''
    `);
    const companies = getEligibleCompanies(result.rows);
    if (companies.length === 0) {
      return { ok: true, skipped: 'no_companies', companies: 0, newSamplesLearned: 0 };
    }

    const results = [];
    for (const companyId of companies) {
      results.push(await processHumanAttendanceLearning(companyId, { learner, logger }));
    }
    return {
      ok: results.every((item) => item.ok !== false),
      companies: companies.length,
      newSamplesLearned: results.reduce((sum, item) => sum + (Number(item.newSamplesLearned) || 0), 0),
    };
  } catch (err) {
    logger.error('[HUMAN-ATTENDANCE-WORKER] Falha ao localizar empresas elegíveis:', err.message);
    return { ok: false, reason: 'company_scan_failed', companies: 0, newSamplesLearned: 0 };
  }
}

module.exports = {
  getEligibleCompanies,
  processHumanAttendanceLearning,
  runHumanAttendanceLearningCycle,
};
