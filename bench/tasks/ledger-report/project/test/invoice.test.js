import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInvoice, roundCurrency, calculateLateFee } from '../src/index.js';

test('rounds USD half-cents up and JPY half-yen to even', () => {
  assert.equal(roundCurrency(10.005, 'USD'), 10.01);
  assert.equal(roundCurrency(100.5, 'JPY'), 100);
  assert.equal(roundCurrency(101.5, 'JPY'), 102);
});

test('waives late fees inside the grace period', () => {
  assert.equal(calculateLateFee({ discountedSubtotal: 100, daysOverdue: 5, currency: 'USD' }), 0);
  assert.equal(calculateLateFee({ discountedSubtotal: 100, daysOverdue: 6, currency: 'USD' }), 0.2);
});

test('builds invoice totals with discounts, tax, then late fee', () => {
  const invoice = buildInvoice({
    customerId: 'cus_123',
    currency: 'USD',
    periodStart: '2026-11-01',
    periodEnd: '2026-12-01',
    items: [{ description: 'Growth plan', unitPriceCents: 4900, quantity: 2 }],
    discounts: [{ kind: 'percent', value: 10 }],
    taxRegion: 'US-CA',
    daysOverdue: 12,
  });
  assert.equal(invoice.subtotal, 98);
  assert.equal(invoice.discountedSubtotal, 88.2);
  assert.equal(invoice.tax, 7.28);
  assert.equal(invoice.lateFee, 1.23);
  assert.equal(invoice.total, 96.71);
});
