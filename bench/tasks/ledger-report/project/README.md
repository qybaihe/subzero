# @acme/billing-core

Internal billing engine used by the subscription and invoicing services.

## Layout

- `src/config.js` — default billing configuration and override resolution.
- `src/currency.js` — currency metadata, cent conversion, and rounding modes.
- `src/plans.js` — subscription plan catalog and lookup helpers.
- `src/discounts.js` — percentage and fixed-amount discounts.
- `src/tax.js` — jurisdiction tax rates and tax calculation.
- `src/fees.js` — overdue invoice late fees.
- `src/billing/cycles.js` — billing period date arithmetic.
- `src/billing/lineItems.js` — line item normalization and totals.
- `src/billing/proration.js` — mid-cycle plan upgrade proration.
- `src/invoice.js` — invoice assembly and total calculation.
- `src/index.js` — public package entry point.

## Example

```js
import { buildInvoice } from './src/index.js';

const invoice = buildInvoice({
  customerId: 'cus_123',
  currency: 'USD',
  periodStart: '2026-11-01',
  periodEnd: '2026-12-01',
  items: [{ description: 'Growth plan', unitPriceCents: 4900, quantity: 1 }],
  discounts: [{ kind: 'percent', value: 10 }],
  taxRegion: 'US-CA',
  daysOverdue: 12,
});
```
