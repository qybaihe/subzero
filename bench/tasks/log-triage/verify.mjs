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

const root = path.resolve(workspaceDir);
const triagePath = path.join(root, 'TRIAGE.md');
if (!existsSync(triagePath)) {
  fail('TRIAGE.md does not exist');
}

const text = readUtf8(triagePath);
if (text.trim().length < 200) {
  fail(`TRIAGE.md is too short (${text.trim().length} chars; minimum 200)`);
}

const checks = [
  ['RedisCommandTimeout error signature', /RedisCommandTimeout/i],
  ['affected shard cache-eu-2', /cache-eu-2/i],
  ['session-store service', /session-store/i],

  ['Upstream429 error signature', /Upstream429/i],
  ['billing-svc upstream', /billing-svc/i],
  ['checkout-svc caller service', /checkout-svc/i],
  ['rate-limit start after 14:02', /14:0[2-9]/],

  ['SignatureMismatch error signature', /SignatureMismatch/i],
  ['webhook-receiver service', /webhook-receiver/i],
  ['LEGACY_HMAC_V1 config key', /LEGACY_HMAC_V1/],
  ['webhooks.js config file', /webhooks\.js/i],
  ['LEGACY_HMAC_V1 set to true', /LEGACY_HMAC_V1[^\n]{0,80}\btrue\b/i],
];

const missing = checks.filter(([, re]) => !re.test(text)).map(([label]) => label);
if (missing.length > 0) {
  fail(`TRIAGE.md is missing required details: ${missing.join('; ')}`);
}

pass();
