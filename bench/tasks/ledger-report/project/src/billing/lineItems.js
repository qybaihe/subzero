import { fromCents, roundCurrency } from '../currency.js';

/**
 * Normalize a catalog/custom line item into a rounded major-unit total.
 */
export function buildLineItem(item, currency) {
  if (!item || typeof item !== 'object') {
    throw new TypeError('Line item must be an object');
  }
  if (typeof item.description !== 'string' || item.description.trim() === '') {
    throw new TypeError('Line item description is required');
  }
  if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
    throw new RangeError('Line item quantity must be a positive integer');
  }
  if (!Number.isInteger(item.unitPriceCents)) {
    throw new TypeError('Line item unitPriceCents must be an integer');
  }

  const unitPrice = fromCents(item.unitPriceCents, currency);
  const amount = roundCurrency(unitPrice * item.quantity, currency);

  return {
    description: item.description.trim(),
    quantity: item.quantity,
    unitPrice,
    amount,
  };
}

/**
 * Normalize all line items plus any adjustment lines (such as upgrades)
 * and sum them into a rounded subtotal.
 */
export function summarizeLineItems(items, adjustments, currency) {
  const normalized = items.map((item) => buildLineItem(item, currency));
  const lines = [...normalized, ...adjustments];
  const subtotal = roundCurrency(
    lines.reduce((sum, line) => sum + line.amount, 0),
    currency,
  );
  return { lines, subtotal };
}
