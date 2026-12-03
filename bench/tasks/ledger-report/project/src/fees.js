import { roundCurrency } from './currency.js';
import { resolveConfig } from './config.js';

/**
 * Calculate the late payment fee for an overdue invoice.
 *
 * Formula (amounts in major currency units):
 *   - No fee when `lateFeeEnabled` is false or `daysOverdue <= lateFeeGraceDays`
 *     (default grace period: 5 days).
 *   - Otherwise `chargeableDays = daysOverdue - lateFeeGraceDays`, and
 *     `rawFee = discountedSubtotal * lateFeeDailyRate * chargeableDays`
 *     (default daily rate: 0.002 = 0.2% of the discounted subtotal per day).
 *   - The fee is capped at `discountedSubtotal * lateFeeMaxPercent`
 *     (default cap: 0.25 = 25% of the discounted subtotal).
 *   - The capped amount is rounded via `roundCurrency` for the invoice currency.
 *
 * Late fees are calculated on the discounted subtotal and are exempt from tax.
 *
 * @param {object} params
 * @param {number} params.discountedSubtotal Subtotal after discounts, in major units.
 * @param {number} params.daysOverdue Whole days past the invoice due date.
 * @param {string} params.currency ISO currency code.
 * @param {object} [params.config] Optional billing config overrides.
 * @returns {number} Rounded late fee in major currency units.
 */
export function calculateLateFee({
  discountedSubtotal,
  daysOverdue = 0,
  currency,
  config,
}) {
  if (typeof discountedSubtotal !== 'number' || !Number.isFinite(discountedSubtotal)) {
    throw new TypeError('discountedSubtotal must be a finite number');
  }
  if (!Number.isInteger(daysOverdue) || daysOverdue < 0) {
    throw new RangeError('daysOverdue must be a non-negative integer');
  }

  const cfg = resolveConfig(config);
  if (!cfg.lateFeeEnabled || discountedSubtotal <= 0) {
    return 0;
  }

  if (daysOverdue <= cfg.lateFeeGraceDays) {
    return 0;
  }

  const chargeableDays = daysOverdue - cfg.lateFeeGraceDays;
  const accrued = discountedSubtotal * cfg.lateFeeDailyRate * chargeableDays;
  const ceiling = discountedSubtotal * cfg.lateFeeMaxPercent;
  const capped = Math.min(accrued, ceiling);

  return roundCurrency(capped, currency);
}

/**
 * Convenience helper describing when an invoice becomes subject to late fees.
 */
export function firstLateFeeDate(dueDateIso, config) {
  const cfg = resolveConfig(config);
  const due = new Date(`${dueDateIso}T00:00:00Z`);
  if (Number.isNaN(due.getTime())) {
    throw new RangeError(`Invalid due date: ${dueDateIso}`);
  }
  due.setUTCDate(due.getUTCDate() + cfg.lateFeeGraceDays + 1);
  return due.toISOString().slice(0, 10);
}
