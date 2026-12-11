const DEFAULT_WARMUP_DAILY_CAPS = [30, 60, 120, 250, 500];
const activeScopes = new Map();
const successfulReservations = new Map();

function positiveInteger(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : null;
}

function resolveCampaignCaps(settings = {}, stage = 1) {
  const configuredRamp = Array.isArray(settings.warmupDailyCaps)
    ? settings.warmupDailyCaps.map(positiveInteger).filter(Boolean).slice(0, 5)
    : DEFAULT_WARMUP_DAILY_CAPS;
  const rampDaily = configuredRamp[Math.min(5, Math.max(1, Math.floor(Number(stage) || 1))) - 1]
    ?? configuredRamp[configuredRamp.length - 1] ?? DEFAULT_WARMUP_DAILY_CAPS[0];
  const configuredDaily = positiveInteger(settings.hardDailyLimit ?? settings.dailyLimit);
  const daily = configuredDaily ? Math.min(configuredDaily, rampDaily) : rampDaily;
  const hourly = positiveInteger(settings.hardHourlyLimit ?? settings.hourlyLimit);
  return { daily, hourly };
}

function withScopeLock(key, callback) {
  const previous = activeScopes.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(callback);
  activeScopes.set(key, current);
  return current.finally(() => {
    if (activeScopes.get(key) === current) activeScopes.delete(key);
  });
}

async function withCampaignSendSlot({ companyId, sessionId, caps, send, countQuery }) {
  if (!companyId || !sessionId) throw new Error('Company and session are required for campaign safety caps.');
  const runQuery = countQuery || require('../src/infrastructure/config/database').query;
  const scope = `${companyId}:${sessionId}`;
  return withScopeLock(scope, async () => {
    const conditions = `(session_id = $2 OR ($2 = 'main' AND (session_id IS NULL OR session_id = '')))`;
    const params = [companyId, sessionId];
    const now = Date.now();
    const priorReservations = (successfulReservations.get(scope) || []).filter((entry) => now - entry.at < 24 * 60 * 60 * 1000);
    successfulReservations.set(scope, priorReservations);
    if (caps?.hourly) {
      const result = await runQuery(
        `SELECT COUNT(*) AS count FROM messages WHERE company_id = $1 AND ${conditions} AND from_me = TRUE AND created_at > NOW() - INTERVAL '1 hour'`,
        params,
      );
      const reserved = priorReservations.filter((entry) => now - entry.at < 60 * 60 * 1000).length;
      if (Number(result.rows?.[0]?.count || 0) + reserved >= caps.hourly) throw Object.assign(new Error('Campaign hourly cap reached.'), { code: 'CAMPAIGN_CAP_REACHED' });
    }
    if (caps?.daily) {
      const result = await runQuery(
        `SELECT COUNT(*) AS count FROM messages WHERE company_id = $1 AND ${conditions} AND from_me = TRUE AND created_at >= CURRENT_DATE`,
        params,
      );
      if (Number(result.rows?.[0]?.count || 0) + priorReservations.length >= caps.daily) throw Object.assign(new Error('Campaign daily cap reached.'), { code: 'CAMPAIGN_CAP_REACHED' });
    }
    const result = await send();
    priorReservations.push({ at: Date.now() });
    successfulReservations.set(scope, priorReservations);
    return result;
  });
}

module.exports = { DEFAULT_WARMUP_DAILY_CAPS, resolveCampaignCaps, withCampaignSendSlot };
