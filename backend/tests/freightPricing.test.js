const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateFreight, getBrazilRegionFromUf, validateDeliveryPricing } = require('../services/freightPricing');

test('maps CEP state abbreviations to Brazilian macroregions', () => {
  assert.equal(getBrazilRegionFromUf('sp'), 'southeast');
  assert.equal(getBrazilRegionFromUf('AM'), 'north');
  assert.equal(getBrazilRegionFromUf('PE'), 'northeast');
  assert.equal(getBrazilRegionFromUf('GO'), 'centerWest');
  assert.equal(getBrazilRegionFromUf('PR'), 'south');
  assert.equal(getBrazilRegionFromUf('XX'), null);
});

test('calculates Camila percentage freight with additive regional percentage points and whole reais', () => {
  const pricing = {
    mode: 'percentage',
    basePercent: 7,
    regionalAddOns: { north: 3, northeast: 2, centerWest: 2, southeast: 0, south: 1 },
  };
  assert.deepEqual(calculateFreight({ itemsSubtotal: 438, region: 'southeast', pricing }), { ok: true, region: 'southeast', amount: 31 });
  assert.deepEqual(calculateFreight({ itemsSubtotal: 438, region: 'north', pricing }), { ok: true, region: 'north', amount: 44 });
});

test('supports fixed and hybrid freight and rounds the resulting fee to whole reais', () => {
  assert.equal(calculateFreight({ itemsSubtotal: 200, region: 'southeast', pricing: { mode: 'fixed', fixedFee: 31 } }).amount, 31);
  assert.equal(calculateFreight({ itemsSubtotal: 438, region: 'south', pricing: {
    mode: 'hybrid', baseFee: 5, basePercent: 4, regionalAddOns: { south: 2 },
  } }).amount, 31);
});

test('does not invent a freight quote when required store rates are absent', () => {
  assert.equal(calculateFreight({ itemsSubtotal: 438, region: 'southeast', pricing: { mode: 'percentage' } }).reason, 'missing_base_percent');
  assert.equal(calculateFreight({ itemsSubtotal: 438, region: 'north', pricing: { mode: 'percentage', basePercent: 7 } }).reason, 'missing_regional_add_on');
  assert.equal(calculateFreight({ itemsSubtotal: 438, region: 'southeast', pricing: { mode: 'hybrid', basePercent: 7 } }).reason, 'missing_base_fee');
});

test('rejects regional percentages outside the configured 0–3 point range', () => {
  assert.equal(validateDeliveryPricing({ mode: 'percentage', basePercent: 5, regionalAddOns: { north: 3.1 } }).valid, false);
  assert.equal(validateDeliveryPricing({ mode: 'percentage', basePercent: 5, regionalAddOns: { southeast: 1 } }).valid, false);
  assert.equal(validateDeliveryPricing({ mode: 'fixed', fixedFee: '' }).valid, false);
});
