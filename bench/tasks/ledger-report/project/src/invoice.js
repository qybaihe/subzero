import { resolveConfig } from './config.js';
import { roundCurrency, toCents } from './currency.js';
import { applyDiscounts } from './discounts.js';
import { calculateTax } from './tax.js';
import { calculateLateFee } from './fees.js';
import { formatPeriodLabel } from './billing/cycles.js';
import { summarizeLineItems } from './billing/lineItems.js';
import { calculateUpgradeProration } from './billing/proration.js';

/**
 * Assemble a complete invoice.
 *
 * Calculation order:
 *   1. Sum line items (plus any plan upgrade adjustment) into `subtotal`.
 *   2. Apply `discount`s to obtain `discountedSubtotal`.
 *   3. Compute `tax` on `discountedSubtotal`.
 *   4. Compute `lateFee` on `discountedSubtotal` and add it after tax
 *      (late fees are tax-exempt).
 *   5. Sum `discountedSubtotal + tax + lateFee` into `total`.
 */
export function buildInvoice({
  customerId,
  currency,
  periodStart,
  periodEnd,
  items = [],
  upgrade,
  discounts = [],
  taxRegion,
  daysOverdue = 0,
  config,
}) {
  if (typeof customerId !== 'string' || customerId.trim() === '') {
    throw new TypeError('customerId is required');
  }

  const cfg = resolveConfig(config);
  const region = taxRegion ?? cfg.defaultTaxRegion;
  const periodLabel = formatPeriodLabel(periodStart, periodEnd);

  const adjustments = [];
  if (upgrade) {
    const prorationLine = calculateUpgradeProration({
      ...upgrade,
      periodStart,
      periodEnd,
      currency,
      config: cfg,
    });
    if (prorationLine) {
      adjustments.push(prorationLine);
    }
  }

  const { lines, subtotal } = summarizeLineItems(items, adjustments, currency);
  const { discountedSubtotal, discountTotal } = applyDiscounts(
    subtotal,
    discounts,
    currency,
    { allowNegative: cfg.allowNegativeSubtotal },
  );

  const tax = calculateTax(discountedSubtotal, currency, region);
  const lateFee = calculateLateFee({
    discountedSubtotal,
    daysOverdue,
    currency,
    config: cfg,
  });

  const total = roundCurrency(discountedSubtotal + tax + lateFee, currency);

  return {
    customerId,
    currency,
    period: { start: periodStart, end: periodEnd, label: periodLabel },
    lines,
    subtotal,
    discountTotal,
    discountedSubtotal,
    taxRegion: region,
    tax,
    daysOverdue,
    lateFee,
    total,
    totalCents: toCents(total, currency),
  };
}
