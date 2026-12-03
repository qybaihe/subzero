import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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
const parserPath = path.join(root, 'src', 'parser.js');
const unitPath = path.join(root, 'test', 'parser.test.js');

if (!existsSync(parserPath)) {
  fail('src/parser.js does not exist');
}
if (!existsSync(unitPath)) {
  fail('test/parser.test.js does not exist');
}

const unitRun = spawnSync(process.execPath, ['--test'], {
  cwd: root,
  encoding: 'utf8',
  timeout: 30000,
});

if (unitRun.error) {
  fail(`node --test failed to run: ${unitRun.error.message}`);
}
if (unitRun.status !== 0) {
  const tail = `${unitRun.stdout || ''}\n${unitRun.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
  fail(`node --test exited with ${unitRun.status}: ${tail.slice(0, 600)}`);
}

const unitSource = readUtf8(unitPath);
for (const snippet of ['100 / 10 / 2', '-(2 + 3) * 2']) {
  if (!unitSource.replace(/\s+/g, '').includes(snippet.replace(/\s+/g, ''))) {
    fail(`test/parser.test.js is missing a unit case for "${snippet}"`);
  }
}

let mod;
try {
  mod = await import(pathToFileURL(parserPath).href);
} catch (err) {
  fail(`Could not import src/parser.js: ${err.message}`);
}

const parseExpression = mod.parseExpression ?? mod.default;
if (typeof parseExpression !== 'function') {
  fail('src/parser.js does not export parseExpression');
}

const cases = [
  ['10 - 3 - 2', 5],
  ['100 / 10 / 2', 5],
  ['-(2 + 3) * 2', -10],
  ['-4 + 10', 6],
  ['2 * -3 + 5', -1],
  ['-(4 - 10) - -2', 8],
  ['3 + 4 * 2 / (1 - 5)', 1],
  ['1.5 * -4 - (2 - 5)', -3],
];

for (const [expr, expected] of cases) {
  let actual;
  try {
    actual = parseExpression(expr);
  } catch (err) {
    fail(`parseExpression(${JSON.stringify(expr)}) threw ${err.name}: ${err.message}`);
  }
  if (typeof actual !== 'number' || !Number.isFinite(actual) || Math.abs(actual - expected) > 1e-9) {
    fail(`parseExpression(${JSON.stringify(expr)}) returned ${actual}, expected ${expected}`);
  }
}

for (const [expr, ErrorType] of [['(1 + 2', SyntaxError], ['6 / (2 - 2)', RangeError]]) {
  let threw = false;
  try {
    parseExpression(expr);
  } catch (err) {
    threw = err instanceof ErrorType;
  }
  if (!threw) {
    fail(`parseExpression(${JSON.stringify(expr)}) did not throw ${ErrorType.name}`);
  }
}

pass();
