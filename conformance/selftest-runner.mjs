// Self-test for run-conformance.mjs -- proves the runner DETECTS broken parsers.
//
// A conformance runner is only worth shipping if it fails when it should. This
// exercises the documented exit-code contract with deliberately broken subjects,
// each written to a temp file and executed as a real child process:
//
//   0 = all vectors green        (good parser)
//   1 = vector failures          (accept-all, reject-all, throws)
//   2 = runner/setup error       (missing module, module without parse)
//
// WHY `throws` EXPECTS 1 AND NOT 2 (this expectation was changed after a run,
// and the change is the point, not a convenience):
//   exit 2 is reserved for "the RUNNER is misconfigured", because action.yml maps
//   it to "the suite could not run". A parser that throws is not a misconfigured
//   runner -- it is a broken SUBJECT, i.e. a vector that failed. Reporting it as
//   exit 2 would tell a maintainer to fix their workflow when the bug is in their
//   parser. To make sure this cannot pass by silently miscounting, the case also
//   requires failed > 0 AND that the diagnosis names the throw.
//
// Run: node conformance/selftest-runner.mjs
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const RUNNER = resolve(HERE, '..', 'run-conformance.mjs');
const GOOD = resolve(HERE, '..', 'eip681.mjs');

const dir = mkdtempSync(join(tmpdir(), 'eip681-selftest-'));

// A parser that accepts literally everything. Must be caught.
// It reports `value: 0n` ON PURPOSE -- BigInt is what crashed the runner before
// the dump() fix, so this case doubles as a regression test for that crash.
writeFileSync(join(dir, 'accept-all.mjs'), `
export function parse(uri) {
  return { ok: true, scheme: 'ethereum', target: '0x0', chainId: 1, value: 0n,
           function: null, args: [], errors: [], canonical: uri };
}
`);

// A parser that rejects literally everything. Must be caught.
writeFileSync(join(dir, 'reject-all.mjs'), `
export function parse(uri) {
  return { ok: false, errors: [{ code: 'Always', message: 'nope' }] };
}
`);

// A parser that THROWS on every input.
writeFileSync(join(dir, 'throws.mjs'), `
export function parse(uri) { throw new Error('parser exploded'); }
`);

// A module that does not export parse().
writeFileSync(join(dir, 'no-parse.mjs'), `export const nothing = 1;`);

const cases = [
  { name: 'bundled parser (control: must be GREEN)', target: GOOD,                     want: 0 },
  { name: 'accept-all (must be CAUGHT)',             target: join(dir, 'accept-all.mjs'), want: 1, needCount: true },
  { name: 'reject-all (must be CAUGHT)',             target: join(dir, 'reject-all.mjs'), want: 1, needCount: true },
  { name: 'throws on every vector',                  target: join(dir, 'throws.mjs'),     want: 1, needCount: true, needText: 'parser threw' },
  { name: 'module without parse()',                  target: join(dir, 'no-parse.mjs'),   want: 2 },
  { name: 'path that does not exist',                target: join(dir, 'nope.mjs'),       want: 2 },
];

let failures = 0;
const rows = [];

for (const c of cases) {
  const r = spawnSync(process.execPath, [RUNNER, c.target, '--json'], {
    encoding: 'utf8', timeout: 120000,
  });
  const got = r.status;
  const exitOk = got === c.want;

  let reported = null;
  try { reported = JSON.parse(r.stdout); } catch (e) {}

  const countOk = !c.needCount || (reported && typeof reported.failed === 'number' && reported.failed > 0);
  const textOk = !c.needText ||
    (r.stdout && r.stdout.includes(c.needText)) ||
    (r.stderr && r.stderr.includes(c.needText));

  const pass = exitOk && countOk && textOk;
  if (!pass) failures++;

  const notes = [];
  if (!exitOk) notes.push('WRONG EXIT CODE (want ' + c.want + ', got ' + got + ')');
  if (!countOk) notes.push('reported failed=' + (reported ? reported.failed : 'unparseable') + ', need > 0');
  if (!textOk) notes.push('diagnosis does not name "' + c.needText + '"');

  rows.push({
    case: c.name, want: c.want, got,
    failed: reported ? reported.failed : 'n/a',
    verdict: pass ? 'PASS' : 'FAIL',
    note: notes.join('; '),
  });
}

const w = (s, n) => String(s).padEnd(n).slice(0, n);
console.log('\n' + w('case', 38) + w('want', 6) + w('got', 6) + w('failed', 8) + 'verdict');
console.log('-'.repeat(78));
for (const r of rows) {
  console.log(w(r.case, 38) + w(r.want, 6) + w(r.got, 6) + w(r.failed, 8) + r.verdict);
  if (r.note) console.log('    -> ' + r.note);
}

console.log('\n' + (failures === 0
  ? `ALL ${rows.length} CONTRACT CASES PASS -- the runner catches every broken subject it was given, and the one green case proves it is not rejecting indiscriminately.`
  : `${failures}/${rows.length} CONTRACT CASES FAILED.`));

rmSync(dir, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
