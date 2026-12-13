// Conformance runner: reads vectors/eip681.conformance.json and exercises a parser
// against every vector (both accept:true and accept:false).
//
// Usage:
//   node run-conformance.mjs                        # test the bundled parser
//   node run-conformance.mjs ./myparser.mjs         # test YOUR parser
//   node run-conformance.mjs ./myparser.mjs --vectors ./vectors.json
//   node run-conformance.mjs ./myparser.mjs --json  # machine-readable summary
//
// A parser module must export: parse(uri) -> { ok, scheme, target, chainId, value,
//   function, args, errors:[{code,message}], canonical }
// This is the shape of eip681.mjs in this repo; adapt if yours differs.
//
// Exit codes: 0 = all green, 1 = vector failures, 2 = runner/setup error.
//
// FIXED 2026-11-29 (found by conformance/selftest-runner.mjs, not by reading):
//   (a) A parser returning BigInt made JSON.stringify throw, so the runner
//       CRASHED on exactly the case it exists to diagnose -- a parser that
//       accepts an invalid URI and happens to report `value: 0n`. Use `dump()`.
//   (b) A parser that threw inside parse() escaped the loop entirely, so the
//       process died with exit 1 and no per-vector diagnosis. A throwing parser
//       is a BROKEN SUBJECT, not a broken runner: catch it, count it as a
//       failed vector, and say "parser threw". Exit stays 1 (vector failures),
//       never 2 -- 2 means the runner itself is misconfigured.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const SCRIPT_DIR = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function parseArgs(argv) {
  const out = { parser: null, vectors: null, json: false, jsonOut: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--vectors') out.vectors = argv[++i];
    else if (a === '--json-out') out.jsonOut = argv[++i];
    else if (!out.parser) out.parser = a;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// Resolve a user-supplied path against CWD first (so it works from the repo
// being tested, i.e. inside a GitHub Action), then against this script's dir
// (so the bundled defaults keep working when run in place).
function resolveInput(p) {
  if (!p) return null;
  const candidates = [
    resolve(process.cwd(), p),
    resolve(SCRIPT_DIR, p),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

const vectorsArg = args.vectors || resolve(SCRIPT_DIR, 'vectors/eip681.conformance.json');
const vectorsPath = resolveInput(vectorsArg) || vectorsArg;
if (!existsSync(vectorsPath)) {
  console.error(`Vectors file not found: ${vectorsArg}`);
  process.exit(2);
}
const suite = JSON.parse(readFileSync(vectorsPath, 'utf8'));

const targetArg = args.parser || resolve(SCRIPT_DIR, 'eip681.mjs');
const targetPath = resolveInput(targetArg) || targetArg;
if (!existsSync(targetPath)) {
  console.error(`Parser module not found: ${targetArg}`);
  console.error('Pass the path to a JS module exporting parse(uri).');
  process.exit(2);
}

const mod = await import(pathToFileURL(targetPath).href);
const parse = mod.parse;
if (typeof parse !== 'function') {
  console.error(`Parser module ${targetArg} does not export parse()`);
  process.exit(2);
}

const norm = (x) => (typeof x === 'bigint' ? x.toString() : x);

// BigInt-safe JSON. Plain JSON.stringify throws on BigInt, which crashed the
// runner on the exact inputs it should have been diagnosing.
const replacer = (_k, v) => (typeof v === 'bigint' ? v.toString() + 'n' : v);
const dump = (x) => {
  if (typeof x === 'undefined') return '<undefined>';
  try { return JSON.stringify(x, replacer); } catch (e) { return String(x); }
};
const show = dump;

let pass = 0, fail = 0;
const failures = [];

for (const v of suite.vectors) {
  let got;
  try {
    got = parse(v.uri) || {};
  } catch (e) {
    // A subject that throws is a failed vector, with the reason named.
    fail++;
    failures.push({
      id: v.id,
      uri: v.uri,
      problems: [`parser threw: ${(e && e.message) ? e.message : String(e)}`],
    });
    continue;
  }
  const problems = [];

  if (v.accept) {
    if (!got.ok) {
      problems.push(`expected ACCEPT, got reject: ${dump(got.errors || [])}`);
    } else {
      for (const [k, want] of Object.entries(v.expect || {})) {
        if (k === 'params') {
          for (const [ak, av] of Object.entries(want)) {
            const gv = got.params ? got.params[ak] : undefined;
            if (norm(gv) !== norm(av)) {
              // NOTE: this used to be a bare problems.push() -- failures
              // printed as "FAIL <id>" with no diagnosis at all.
              problems.push(`params.${ak}: expected ${show(av)}, got ${show(gv)}`);
            }
          }
        } else if (k === 'chainId' && want === null) {
          if (got.chainId !== null && typeof got.chainId !== 'undefined') {
            problems.push(`chainId: expected null (no @chainId), got ${show(got.chainId)}`);
          }
        } else {
          const gv = got[k];
          if (norm(gv) !== norm(want)) {
            problems.push(`${k}: expected ${show(want)}, got ${show(gv)}`);
          }
        }
      }
    }
  } else {
    if (got.ok) {
      problems.push(`expected REJECT, got accept -> ${dump(got)}`);
    }
    if (v.expect_error) {
      const codes = (got.errors || []).map((e) => e.code);
      if (!codes.includes(v.expect_error)) {
        problems.push(`expected error '${v.expect_error}', got ${dump(codes)}`);
      }
    }
  }

  if (problems.length === 0) { pass++; continue; }
  fail++;
  failures.push({ id: v.id, uri: v.uri, problems });
}

const summary = {
  suite: suite.version,
  parser: targetArg,
  passed: pass,
  failed: fail,
  total: pass + fail,
  failures,
};

// Written to a FILE so the caller never has to trust stdout. A parser that
// console.log()s during parse() would otherwise corrupt a piped JSON summary.
// Failing to write the summary is a SETUP error (2), never a vector failure.
if (args.jsonOut) {
  try {
    writeFileSync(args.jsonOut, JSON.stringify(summary, null, 2) + '\n');
  } catch (e) {
    console.error(`Cannot write --json-out ${args.jsonOut}: ${e.message}`);
    process.exit(2);
  }
}

if (args.json) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(`\nEIP-681 conformance -- ${pass}/${pass + fail} vectors passed  (suite ${suite.version}, parser: ${targetArg})\n`);
  for (const f of failures) {
    console.log(`FAIL ${f.id}`);
    console.log(`     uri: ${f.uri}`);
    for (const p of f.problems) console.log(`     ${p}`);
  }
  if (fail === 0) console.log('All vectors green.');
}
process.exit(fail ? 1 : 0);
