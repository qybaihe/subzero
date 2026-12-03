import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function fail(reason) {
  process.stdout.write(JSON.stringify({ passed: false, reason }) + '\n');
  process.exit(1);
}

function pass() {
  process.stdout.write(JSON.stringify({ passed: true }) + '\n');
  process.exit(0);
}

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  fail('Missing workspaceDir argument');
}

const outPath = path.join(path.resolve(workspaceDir), 'normalized.json');
if (!existsSync(outPath)) {
  fail('normalized.json does not exist');
}

let data;
try {
  data = JSON.parse(readFileSync(outPath, 'utf8'));
} catch (err) {
  fail(`normalized.json is not valid JSON: ${err.message}`);
}

if (!Array.isArray(data)) {
  fail('normalized.json must contain a JSON array');
}

const expected = [
  { order_id: 'ORD-1001', customer: 'Acme, Inc.', order_date: '2026-11-02', amount_cents: 123450, updated_at: '2026-11-02T08:15:00Z' },
  { order_id: 'ORD-1002', customer: "Bob's Bakery", order_date: '2026-11-03', amount_cents: 4599, updated_at: '2026-11-03T11:20:00Z' },
  { order_id: 'ORD-1003', customer: 'Chen & Sons', order_date: '2026-11-03', amount_cents: 8000, updated_at: '2026-11-04T09:05:00Z' },
  { order_id: 'ORD-1004', customer: 'Delta "Quote" Co', order_date: '2026-11-04', amount_cents: 25000, updated_at: '2026-11-04T14:00:00Z' },
  { order_id: 'ORD-1005', customer: 'Éclair Patisserie', order_date: '2026-11-05', amount_cents: -4500, updated_at: '2026-11-05T10:30:00Z' },
  { order_id: 'ORD-1006', customer: 'Fjord Logistics, Ltd.', order_date: '2026-11-05', amount_cents: 99999, updated_at: '2026-11-06T07:45:00Z' },
  { order_id: 'ORD-1007', customer: 'Greenfield Labs', order_date: '2026-11-06', amount_cents: 150000, updated_at: '2026-11-06T12:00:00Z' },
  { order_id: 'ORD-1008', customer: 'Harbor & Co.', order_date: '2026-11-07', amount_cents: 7250, updated_at: '2026-11-07T09:12:00Z' },
  { order_id: 'ORD-1009', customer: 'Indigo Design', order_date: '2026-11-07', amount_cents: -120000, updated_at: '2026-11-08T15:30:00Z' },
  { order_id: 'ORD-1010', customer: 'Juniper, LLC', order_date: '2026-11-08', amount_cents: 305, updated_at: '2026-11-08T08:05:00Z' },
  { order_id: 'ORD-1011', customer: 'Kite Systems', order_date: '2026-11-09', amount_cents: 64000, updated_at: '2026-11-09T13:40:00Z' },
  { order_id: 'ORD-1012', customer: 'Lumen "Bright" Inc.', order_date: '2026-11-09', amount_cents: 18995, updated_at: '2026-11-09T17:55:00Z' },
  { order_id: 'ORD-1013', customer: 'Maple & Main', order_date: '2026-11-10', amount_cents: -1999, updated_at: '2026-11-10T11:11:00Z' },
  { order_id: 'ORD-1014', customer: 'Nimbus, S.A.', order_date: '2026-11-10', amount_cents: 45000, updated_at: '2026-11-10T16:20:00Z' },
  { order_id: 'ORD-1015', customer: 'Orchid Works', order_date: '2026-11-11', amount_cents: 10050, updated_at: '2026-11-11T10:10:00Z' },
  { order_id: 'ORD-1016', customer: 'Pine & Peak', order_date: '2026-11-11', amount_cents: -750, updated_at: '2026-11-12T08:00:00Z' },
  { order_id: 'ORD-1017', customer: 'Quartz Analytics', order_date: '2026-11-12', amount_cents: 275000, updated_at: '2026-11-12T14:25:00Z' },
  { order_id: 'ORD-1018', customer: 'Riverstone, Inc.', order_date: '2026-11-12', amount_cents: 88, updated_at: '2026-11-12T18:45:00Z' },
];

if (data.length !== expected.length) {
  fail(`Expected ${expected.length} unique records, got ${data.length}`);
}

const expectedKeys = ['order_id', 'customer', 'order_date', 'amount_cents', 'updated_at'].sort();

for (let i = 0; i < expected.length; i++) {
  const row = data[i];
  const want = expected[i];
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    fail(`Record at index ${i} is not an object`);
  }
  const keys = Object.keys(row).sort();
  if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) {
    fail(`Record ${row.order_id ?? i} has wrong keys: ${keys.join(',')}`);
  }
  if (row.order_id !== want.order_id) {
    fail(`Record at index ${i}: expected order_id ${want.order_id}, got ${row.order_id} (must be deduplicated and sorted ascending)`);
  }
  if (typeof row.order_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.order_date) || row.order_date !== want.order_date) {
    fail(`Record ${want.order_id}: expected ISO order_date ${want.order_date}, got ${JSON.stringify(row.order_date)}`);
  }
  if (!Number.isInteger(row.amount_cents) || row.amount_cents !== want.amount_cents) {
    fail(`Record ${want.order_id}: expected amount_cents ${want.amount_cents}, got ${JSON.stringify(row.amount_cents)}`);
  }
  if (typeof row.updated_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(row.updated_at) || row.updated_at !== want.updated_at) {
    fail(`Record ${want.order_id}: expected ISO updated_at ${want.updated_at}, got ${JSON.stringify(row.updated_at)}`);
  }
  if (row.customer !== want.customer) {
    fail(`Record ${want.order_id}: expected customer ${JSON.stringify(want.customer)}, got ${JSON.stringify(row.customer)}`);
  }
}

pass();
