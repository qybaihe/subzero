import { roundCurrency } from './currency.js';

function validateDiscount(discount) {
  if (!discount || typeof discount !== 'object') {
    throw new TypeError('Discount must be an object');
  }
  if (discount.kind !== 'percent' && discount.kind !== 'fixed') {
    throw new Error(`Unsupported discount kind: ${discount.kind}`);
  }
  if (typeof discount.value !== 'number' || !Number.isFinite(discount.value) || discount.value < 0) {
    throw new RangeError('Discount value must be a non-negative finite number');
  }
  if (discount.kind === 'percent' && discount.value > 100) {
    throw new RangeError('Percentage discount cannot exceed 100');
  }
}

/**
 * Apply percentage discounts first (multiplicatively), then fixed-amount
 * discounts, rounding each step in the invoice currency.
 *
 * @returns {{ discountedSubtotal: number, discountTotal: number }}
 */
export function applyDiscounts(subtotal, discounts = [], currency, { allowNegative = false } = {}) {
  if (typeof subtotal !== 'number' || !Number.isFinite(subtotal) || subtotal < 0) {
    throw new RangeError('subtotal must be a non-negative finite number');
  }

  const percentDiscounts = discounts.filter((d) => d.kind === 'percent');
  const fixedDiscounts = discounts.filter((d) => d.kind === 'fixed');
  for (const d of discounts) {
    validateDiscount(d);
  }

  let running = subtotal;
  for (const d of percentDiscounts) {
    running = roundCurrency(running * (1 - d.value / 100), currency);
  }

  for (const d of fixedDiscounts) {
    running = roundCurrency(running - d.value, currency);
    if (!allowNegative && running < 0) {
      running = 0;
    }
  }

  return {
    discountedSubtotal: running,
    discountTotal: roundCurrency(subtotal - running, currency),
  };
}
