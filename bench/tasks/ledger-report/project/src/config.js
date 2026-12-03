/**
 * Global billing defaults. Callers may pass a partial override object to
 * `resolveConfig` or directly to `buildInvoice({ config })`.
 */
export const DEFAULT_BILLING_CONFIG = Object.freeze({
  // When true, mid-cycle plan upgrades are charged proportionally to the
  // number of days remaining in the billing period. When false, upgrades
  // charge the full period price difference immediately.
  prorateUpgrades: true,

  // Late fee controls (see src/fees.js).
  lateFeeEnabled: true,
  lateFeeGraceDays: 5,
  lateFeeDailyRate: 0.002,
  lateFeeMaxPercent: 0.25,

  // Discounts may never reduce a subtotal below zero.
  allowNegativeSubtotal: false,

  // Default tax region when the invoice does not specify one.
  defaultTaxRegion: 'US-CA',
});

const NUMERIC_KEYS = new Set([
  'lateFeeGraceDays',
  'lateFeeDailyRate',
  'lateFeeMaxPercent',
]);

const BOOLEAN_KEYS = new Set([
  'prorateUpgrades',
  'lateFeeEnabled',
  'allowNegativeSubtotal',
]);

/**
 * Merge caller overrides with library defaults and validate types.
 *
 * @param {Partial<typeof DEFAULT_BILLING_CONFIG>} [overrides]
 * @returns {typeof DEFAULT_BILLING_CONFIG}
 */
export function resolveConfig(overrides = {}) {
  if (overrides === null || typeof overrides !== 'object') {
    throw new TypeError('Billing config overrides must be an object');
  }

  const merged = { ...DEFAULT_BILLING_CONFIG };

  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in DEFAULT_BILLING_CONFIG)) {
      throw new Error(`Unknown billing config key: ${key}`);
    }

    if (NUMERIC_KEYS.has(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new RangeError(`Config ${key} must be a non-negative finite number`);
      }
      merged[key] = value;
    } else if (BOOLEAN_KEYS.has(key)) {
      if (typeof value !== 'boolean') {
        throw new TypeError(`Config ${key} must be a boolean`);
      }
      merged[key] = value;
    } else if (key === 'defaultTaxRegion') {
      if (typeof value !== 'string' || value.length === 0) {
        throw new TypeError('Config defaultTaxRegion must be a non-empty string');
      }
      merged[key] = value;
    }
  }

  if (!Number.isInteger(merged.lateFeeGraceDays)) {
    throw new RangeError('Config lateFeeGraceDays must be an integer');
  }

  return Object.freeze(merged);
}
