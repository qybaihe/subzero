const DAY_MS = 24 * 60 * 60 * 1000;

export function parseIsoDay(isoDay, fieldName = 'date') {
  if (typeof isoDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    throw new RangeError(`${fieldName} must be an ISO YYYY-MM-DD string`);
  }
  const ms = Date.parse(`${isoDay}T00:00:00Z`);
  if (Number.isNaN(ms)) {
    throw new RangeError(`${fieldName} is not a valid calendar date`);
  }
  return ms;
}

/**
 * Number of whole days in the half-open billing period [periodStart, periodEnd).
 */
export function daysInPeriod(periodStart, periodEnd) {
  const start = parseIsoDay(periodStart, 'periodStart');
  const end = parseIsoDay(periodEnd, 'periodEnd');
  const days = Math.round((end - start) / DAY_MS);
  if (days <= 0) {
    throw new RangeError('periodEnd must be after periodStart');
  }
  return days;
}

/**
 * Whole days remaining from `asOf` (inclusive) until `periodEnd` (exclusive).
 */
export function daysRemainingInPeriod(asOf, periodEnd) {
  const now = parseIsoDay(asOf, 'asOf');
  const end = parseIsoDay(periodEnd, 'periodEnd');
  return Math.max(0, Math.round((end - now) / DAY_MS));
}

export function formatPeriodLabel(periodStart, periodEnd) {
  parseIsoDay(periodStart, 'periodStart');
  parseIsoDay(periodEnd, 'periodEnd');
  return `${periodStart} .. ${periodEnd}`;
}
