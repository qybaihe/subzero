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

function readUtf8(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (err) {
    fail(`Cannot read ${path.basename(filePath)}: ${err.message}`);
  }
}

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  fail('Missing workspaceDir argument');
}

const reportPath = path.join(path.resolve(workspaceDir), 'REPORT.md');
if (!existsSync(reportPath)) {
  fail('REPORT.md does not exist');
}

const text = readUtf8(reportPath);
if (text.trim().length < 200) {
  fail(`REPORT.md is too short (${text.trim().length} chars; minimum 200)`);
}

const checks = [
  // (a) Late fee function, file, and formula
  ['late fee function name calculateLateFee', /calculateLateFee/],
  ['late fee file src/fees.js', /fees\.js/i],
  ['daily rate 0.002 (0.2%)', /(0\.002|0\.2\s*%)/],
  ['grace period mention', /grace/i],
  ['5 grace days', /\b5\b/],
  ['25% (0.25) cap', /(0\.25|25\s*%)/],
  ['cap / min logic', /\b(cap|capped|ceiling|min)\b/i],
  ['daysOverdue term', /daysOverdue/],

  // (b) Order of operations: discount -> tax -> lateFee, late fee tax-exempt
  ['order discount then tax then lateFee', /discount[\s\S]{0,300}\btax\b[\s\S]{0,300}late[\s_-]*fee/i],
  ['late fees excluded from tax / added after tax', /(tax[\s-]*exempt|exempt\s+from\s+tax|not\s+taxed|after\s+tax|added\s+last|excluding\s+late)/i],

  // (c) Currency rounding: USD half-up to cents, JPY half-even to whole yen
  ['roundCurrency function', /roundCurrency/],
  ['USD currency', /\bUSD\b/],
  ['JPY currency', /\bJPY\b/],
  ['USD half-up rule', /half[\s-]*up/i],
  ['JPY half-even / banker rule', /(half[\s-]*even|banker)/i],
  ['USD cents / 2 decimals', /(half[\s-]*cent|2\s*(decimal|fraction)|nearest\s+cent)/i],
  ['JPY whole yen / 0 decimals', /(whole\s*yen|0\s*(decimal|fraction)|nearest\s+even|half[\s-]*yen)/i],

  // (d) Proration config flag and default
  ['prorateUpgrades flag', /prorateUpgrades/],
  ['config file src/config.js', /config\.js/i],
  ['default value true', /(default[^\n]{0,60}\btrue\b|\btrue\b[^\n]{0,40}\bdefault\b)/i],
  ['setting false disables proration', /\bfalse\b/],
  ['full period difference when disabled', /(full\s+(period\s+)?(price\s+)?difference|unprorated|without\s+prorat|no\s+prorat)/i],
];

const missing = checks.filter(([, re]) => !re.test(text)).map(([label]) => label);
if (missing.length > 0) {
  fail(`REPORT.md is missing required details: ${missing.join('; ')}`);
}

pass();
