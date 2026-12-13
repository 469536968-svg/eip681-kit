// Proves the --json-out fix: a parser that pollutes stdout must not corrupt the
// summary. Before the fix the action piped stdout into conformance.json, so any
// console.log() during parse() broke require(), both counts defaulted to 0, and
// the action announced "0 vector(s) failed" while exiting 1.
//
// This test asserts BOTH directions:
//   A. --json-out file is valid JSON with correct counts even when stdout is noisy
//   B. the OLD approach (stdout -> JSON) genuinely fails on the same parser,
//      so the test cannot pass by testing nothing.
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const RUNNER = resolve(HERE, '..', 'run-conformance.mjs');

const dir = mkdtempSync(join(tmpdir(), 'eip681-jsonout-'));

// A parser that accepts everything AND logs to stdout on every call.
writeFileSync(join(dir, 'noisy.mjs'), `
export function parse(uri) {
  console.log('debug: parsing ' + uri);
  console.log('{not json at all}');
  return { ok: true, scheme: 'ethereum', target: '0x0', chainId: 1, value: 0n,
           function: null, args: [], errors: [], canonical: uri };
}
`);

let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + detail + ']' : ''));
};

// --- A. with --json-out ---
const summaryPath = join(dir, 'summary.json');
const rA = spawnSync(process.execPath, [RUNNER, join(dir, 'noisy.mjs'), '--json-out', summaryPath], {
  encoding: 'utf8', timeout: 120000,
});
console.log('\n--- A: runner with --json-out ---');
console.log('  exit=' + rA.status + ' (want 1: noisy parser accepts invalid URIs)');
check('A1 exit code 1', rA.status === 1, 'got ' + rA.status);
check('A2 summary file exists', existsSync(summaryPath));
check('A3 stdout IS polluted (proves the test is real)',
  rA.stdout.includes('debug: parsing'), 'stdout has debug lines');

let sum = null;
try { sum = JSON.parse(readFileSync(summaryPath, 'utf8')); } catch (e) {
  console.log('  parse error: ' + e.message);
}
check('A4 summary file parses as JSON', sum !== null);
check('A5 failed > 0 (counts not zeroed)', !!sum && typeof sum.failed === 'number' && sum.failed > 0,
  sum ? 'failed=' + sum.failed : 'no summary');
check('A6 passed is a number', !!sum && typeof sum.passed === 'number',
  sum ? 'passed=' + sum.passed : 'no summary');
check('A7 failures array populated', !!sum && Array.isArray(sum.failures) && sum.failures.length === sum.failed,
  sum ? 'failures=' + sum.failures.length : 'no summary');

// --- B. the OLD approach must fail on the same parser ---
console.log('\n--- B: OLD approach (stdout -> JSON) must break ---');
const oldPath = join(dir, 'old.json');
writeFileSync(oldPath, rA.stdout);  // exactly what the old action did: pipe stdout
let oldParsed = null;
try { oldParsed = JSON.parse(readFileSync(oldPath, 'utf8')); } catch (e) { /* expected */ }
check('B1 old approach produces corrupt JSON (the bug is real)', oldParsed === null,
  oldParsed ? 'unexpectedly parsed -- the fixture is not noisy enough' : 'parse failed as predicted');

console.log('\n' + (failures === 0
  ? 'ALL 8 CHECKS PASS -- --json-out survives a parser that pollutes stdout, and the old path provably breaks on the same input.'
  : failures + ' CHECK(S) FAILED'));

rmSync(dir, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
