import { fromCents, roundCurrency } from '../currency.js';
import { resolveConfig } from '../config.js';
import { getPlan, getPlanPriceCents, isUpgrade } from '../plans.js';
import { daysInPeriod, daysRemainingInPeriod } from './cycles.js';

/**
 * Compute the adjustment line for a mid-cycle plan change.
 *
 * - Downgrades and lateral moves return null (handled at next renewal).
 * - When `config.prorateUpgrades` is `true` (the default), the customer pays
 *   the per-day price difference multiplied by the days remaining in the period.
 * - When `config.prorateUpgrades` is `false`, proration is disabled: an upgrade
 *   immediately charges the full period price difference regardless of how many
 *   days remain.
 */
export function calculateUpgradeProration({
  fromPlanId,
  toPlanId,
  periodStart,
  periodEnd,
  effectiveDate,
  currency,
  config,
}) {
  if (fromPlanId === toPlanId || !isUpgrade(fromPlanId, toPlanId)) {
    return null;
  }

  const cfg = resolveConfig(config);
  const fromPlan = getPlan(fromPlanId);
  const toPlan = getPlan(toPlanId);
  const totalDays = daysInPeriod(periodStart, periodEnd);
  const remainingDays = daysRemainingInPeriod(effectiveDate, periodEnd);

  if (cfg.prorateUpgrades && remainingDays === 0) {
    return null;
  }

  const fromPrice = fromCents(getPlanPriceCents(fromPlanId, currency), currency);
  const toPrice = fromCents(getPlanPriceCents(toPlanId, currency), currency);
  const periodDifference = roundCurrency(toPrice - fromPrice, currency);

  const amount = cfg.prorateUpgrades
    ? roundCurrency((periodDifference * remainingDays) / totalDays, currency)
    : periodDifference;

  const description = cfg.prorateUpgrades
    ? `Upgrade ${fromPlan.name} -> ${toPlan.name} (${remainingDays}/${totalDays} days)`
    : `Upgrade ${fromPlan.name} -> ${toPlan.name} (full period difference, proration disabled)`;

  return {
    description,
    quantity: 1,
    unitPrice: amount,
    amount,
    metadata: {
      fromPlanId,
      toPlanId,
      prorated: cfg.prorateUpgrades,
      remainingDays: cfg.prorateUpgrades ? remainingDays : totalDays,
      totalDays,
    },
  };
}
