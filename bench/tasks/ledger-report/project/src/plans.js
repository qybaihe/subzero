import { getCurrency } from './currency.js';

/**
 * Plan prices are stored in minor units per billing interval.
 */
export const PLANS = Object.freeze({
  starter: Object.freeze({
    id: 'starter',
    name: 'Starter',
    tier: 1,
    interval: 'month',
    prices: Object.freeze({ USD: 1900, EUR: 1800, GBP: 1500, JPY: 2800, KWD: 5900 }),
  }),
  growth: Object.freeze({
    id: 'growth',
    name: 'Growth',
    tier: 2,
    interval: 'month',
    prices: Object.freeze({ USD: 4900, EUR: 4600, GBP: 3900, JPY: 7200, KWD: 14900 }),
  }),
  scale: Object.freeze({
    id: 'scale',
    name: 'Scale',
    tier: 3,
    interval: 'month',
    prices: Object.freeze({ USD: 14900, EUR: 13900, GBP: 11900, JPY: 22000, KWD: 45900 }),
  }),
  enterprise: Object.freeze({
    id: 'enterprise',
    name: 'Enterprise',
    tier: 4,
    interval: 'month',
    prices: Object.freeze({ USD: 49900, EUR: 46900, GBP: 39900, JPY: 74000, KWD: 153900 }),
  }),
});

export function getPlan(planId) {
  const plan = PLANS[planId];
  if (!plan) {
    throw new Error(`Unknown plan: ${planId}`);
  }
  return plan;
}

/**
 * Return the plan price in minor units for the given currency.
 */
export function getPlanPriceCents(planId, currencyCode) {
  const plan = getPlan(planId);
  const currency = getCurrency(currencyCode);
  const price = plan.prices[currency.code];
  if (price === undefined) {
    throw new Error(`Plan ${planId} is not priced in ${currency.code}`);
  }
  return price;
}

export function isUpgrade(fromPlanId, toPlanId) {
  return getPlan(toPlanId).tier > getPlan(fromPlanId).tier;
}
