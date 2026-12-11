const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveCampaignCaps, withCampaignSendSlot } = require('../services/campaignSafety');

test('campaign warm-up caps clamp configured daily limits without inventing higher limits', () => {
  assert.deepEqual(resolveCampaignCaps({}, 1), { daily: 30, hourly: null });
  assert.deepEqual(resolveCampaignCaps({ hardDailyLimit: 80, hardHourlyLimit: 12 }, 3), { daily: 80, hourly: 12 });
  assert.deepEqual(resolveCampaignCaps({ dailyLimit: 600, warmupDailyCaps: [10, 20, 40] }, 2), { daily: 20, hourly: null });
});

test('campaign sends stop at scoped daily cap and serialize concurrent reservations', async () => {
  let sent = 0;
  const countQuery = async (_sql, params) => {
    assert.deepEqual(params, ['tenant-a', 'session-a']);
    return { rows: [{ count: String(sent) }] };
  };
  const send = async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
    sent += 1;
  };
  const args = { companyId: 'tenant-a', sessionId: 'session-a', caps: { daily: 1 }, countQuery, send };
  const outcomes = await Promise.allSettled([withCampaignSendSlot(args), withCampaignSendSlot(args)]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(sent, 1);
  const rejected = outcomes.find(result => result.status === 'rejected');
  assert.equal(rejected.reason.code, 'CAMPAIGN_CAP_REACHED');
});
