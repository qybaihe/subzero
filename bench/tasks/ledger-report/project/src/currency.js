/**
 * Supported currencies and their rounding policies.
 *
 * Monetary amounts flowing through the invoice pipeline are expressed in
 * major units (dollars, yen, dinars). Plan prices in the catalog are stored
 * as integer minor units (`priceCents`) and converted with `fromCents`.
 */
export const CURRENCIES = Object.freeze({
  USD: Object.freeze({ code: 'USD', fractionDigits: 2, rounding: 'half-up' }),
  EUR: Object.freeze({ code: 'EUR', fractionDigits: 2, rounding: 'half-up' }),
  GBP: Object.freeze({ code: 'GBP', fractionDigits: 2, rounding: 'half-up' }),
  JPY: Object.freeze({ code: 'JPY', fractionDigits: 0, rounding: 'half-even' }),
  KWD: Object.freeze({ code: 'KWD', fractionDigits: 3, rounding: 'half-up' }),
});

export function getCurrency(code) {
  if (typeof code !== 'string') {
    throw new TypeError('Currency code must be a string');
  }
  const currency = CURRENCIES[code.toUpperCase()];
  if (!currency) {
    throw new Error(`Unsupported currency: ${code}`);
  }
  return currency;
}

function pow10(exp) {
  return 10 ** exp;
}

/**
 * Round half away from zero (standard commercial "half-up" rounding).
 * For USD, an exact half-cent such as 10.005 rounds to 10.01, and
 * -10.005 rounds to -10.01.
 */
export function roundHalfUp(value, fractionDigits) {
  const factor = pow10(fractionDigits);
  const scaled = value * factor;
  const sign = scaled < 0 ? -1 : 1;
  // Strip binary floating-point noise at exact decimal ties.
  const magnitude = Math.abs(scaled);
  const floor = Math.floor(magnitude);
  const fraction = magnitude - floor;
  const rounded = fraction >= 0.5 - 1e-12 ? floor + 1 : floor;
  return (sign * rounded) / factor;
}

/**
 * Round half to even ("banker's rounding"), used for JPY whole-yen totals.
 * Exact half-yen ties round to the nearest even integer: 100.5 -> 100,
 * 101.5 -> 102, -100.5 -> -100.
 */
export function roundHalfEven(value, fractionDigits) {
  const factor = pow10(fractionDigits);
  const scaled = value * factor;
  const sign = scaled < 0 ? -1 : 1;
  const magnitude = Math.abs(scaled);
  const floor = Math.floor(magnitude);
  const fraction = magnitude - floor;
  const epsilon = 1e-12;

  let rounded;
  if (Math.abs(fraction - 0.5) <= epsilon) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else if (fraction > 0.5) {
    rounded = floor + 1;
  } else {
    rounded = floor;
  }

  return (sign * rounded) / factor;
}

/**
 * Round a major-unit amount according to the target currency's fraction
 * digits and tie-breaking rule.
 *
 * - USD / EUR / GBP: 2 fraction digits, half-up (half-cent rounds up in magnitude).
 * - JPY: 0 fraction digits, half-even (half-yen rounds to the nearest even yen).
 * - KWD: 3 fraction digits, half-up.
 */
export function roundCurrency(amount, currencyCode) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new TypeError('Amount to round must be a finite number');
  }
  const currency = getCurrency(currencyCode);
  const result = currency.rounding === 'half-even'
    ? roundHalfEven(amount, currency.fractionDigits)
    : roundHalfUp(amount, currency.fractionDigits);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Convert integer minor units (e.g. cents) into rounded major units.
 */
export function fromCents(cents, currencyCode) {
  if (!Number.isInteger(cents)) {
    throw new TypeError('Minor unit amount must be an integer');
  }
  const currency = getCurrency(currencyCode);
  return roundCurrency(cents / pow10(currency.fractionDigits), currency.code);
}

/**
 * Convert a major-unit amount into integer minor units using currency rounding.
 */
export function toCents(amount, currencyCode) {
  const currency = getCurrency(currencyCode);
  const rounded = roundCurrency(amount, currency.code);
  return Math.round(rounded * pow10(currency.fractionDigits));
}
