import { roundCurrency } from './currency.js';

/**
 * Flat effective tax rates by billing region.
 */
export const TAX_RATES = Object.freeze({
  'US-CA': 0.0825,
  'US-NY': 0.08875,
  'US-TX': 0.0625,
  'US-OR': 0,
  'EU-DE': 0.19,
  'EU-FR': 0.2,
  'JP-JP': 0.1,
  'GB-UK': 0.2,
});

export function getTaxRate(region) {
  if (typeof region !== 'string') {
    throw new TypeError('Tax region must be a string');
  }
  const rate = TAX_RATES[region.toUpperCase()];
  if (rate === undefined) {
    throw new Error(`Unknown tax region: ${region}`);
  }
  return rate;
}

/**
 * Calculate sales/consumption tax on the taxable base (the discounted
 * subtotal). Late fees are not passed into this function because they are
 * tax-exempt.
 */
export function calculateTax(taxableAmount, currency, taxRegion) {
  if (typeof taxableAmount !== 'number' || !Number.isFinite(taxableAmount)) {
    throw new TypeError('taxableAmount must be a finite number');
  }
  if (taxableAmount <= 0) {
    return 0;
  }
  const rate = getTaxRate(taxRegion);
  return roundCurrency(taxableAmount * rate, currency);
}
