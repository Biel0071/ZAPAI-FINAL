'use strict';

const BRAZIL_REGIONS = Object.freeze({
  north: ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'],
  northeast: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
  centerWest: ['DF', 'GO', 'MT', 'MS'],
  southeast: ['ES', 'MG', 'RJ', 'SP'],
  south: ['PR', 'RS', 'SC'],
});

const REGION_KEYS = Object.keys(BRAZIL_REGIONS);

function isNumericValue(value) {
  return value != null && String(value).trim() !== '' && Number.isFinite(Number(value));
}

function getBrazilRegionFromUf(uf) {
  const normalizedUf = String(uf || '').trim().toUpperCase();
  return REGION_KEYS.find(region => BRAZIL_REGIONS[region].includes(normalizedUf)) || null;
}

function validateDeliveryPricing(pricing) {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) {
    return { valid: false, error: 'A configuração de frete deve ser um objeto.' };
  }
  if (!['fixed', 'percentage', 'hybrid'].includes(pricing.mode)) {
    return { valid: false, error: 'Modo de frete inválido.' };
  }

  for (const field of ['fixedFee', 'baseFee']) {
    if (pricing[field] != null && (!isNumericValue(pricing[field]) || !Number.isInteger(Number(pricing[field])) || Number(pricing[field]) < 0)) {
      return { valid: false, error: `${field} deve ser um valor inteiro não negativo em reais.` };
    }
  }
  if (pricing.basePercent != null && (!isNumericValue(pricing.basePercent) || Number(pricing.basePercent) < 0 || Number(pricing.basePercent) > 100)) {
    return { valid: false, error: 'O percentual-base deve estar entre 0 e 100.' };
  }

  if (pricing.regionalAddOns != null && (typeof pricing.regionalAddOns !== 'object' || Array.isArray(pricing.regionalAddOns))) {
    return { valid: false, error: 'Os adicionais regionais devem ser um objeto.' };
  }
  const addOns = pricing.regionalAddOns || {};
  for (const region of REGION_KEYS) {
    const value = region === 'southeast' ? (addOns[region] ?? 0) : addOns[region];
    if (value != null && (!isNumericValue(value) || Number(value) < 0 || Number(value) > 3)) {
      return { valid: false, error: 'Os adicionais regionais devem estar entre 0 e 3 pontos percentuais.' };
    }
  }
  if (Number(addOns.southeast || 0) !== 0) {
    return { valid: false, error: 'A região Sudeste não pode ter adicional regional.' };
  }
  return { valid: true };
}

function calculateFreight({ itemsSubtotal, region, pricing }) {
  const validation = validateDeliveryPricing(pricing);
  if (!validation.valid) return { ok: false, reason: 'invalid_pricing', error: validation.error };

  const subtotal = Number(itemsSubtotal);
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    return { ok: false, reason: 'invalid_subtotal' };
  }
  if (!REGION_KEYS.includes(region)) return { ok: false, reason: 'unknown_region' };

  const fixedFee = pricing.fixedFee == null ? null : Number(pricing.fixedFee);
  const baseFee = pricing.baseFee == null ? 0 : Number(pricing.baseFee);
  const basePercent = pricing.basePercent == null ? null : Number(pricing.basePercent);
  const regionalAddOn = region === 'southeast' ? 0 : pricing.regionalAddOns?.[region];

  if (pricing.mode === 'fixed') {
    if (fixedFee == null) return { ok: false, reason: 'missing_fixed_fee' };
    return { ok: true, region, amount: Math.round(fixedFee) };
  }
  if (pricing.mode === 'hybrid' && pricing.baseFee == null) {
    return { ok: false, reason: 'missing_base_fee' };
  }
  if (basePercent == null) return { ok: false, reason: 'missing_base_percent' };
  if (region !== 'southeast' && regionalAddOn == null) {
    return { ok: false, reason: 'missing_regional_add_on' };
  }

  const amount = (pricing.mode === 'hybrid' ? baseFee : 0)
    + (subtotal * (basePercent + Number(regionalAddOn || 0)) / 100);
  return { ok: true, region, amount: Math.round(amount) };
}

module.exports = { BRAZIL_REGIONS, getBrazilRegionFromUf, validateDeliveryPricing, calculateFreight };
