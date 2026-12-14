// Proves the vector corpus is jointly SATISFIABLE.
//
// conformance/SUBJECTS.md documents that real parsers score 28/49 and 34/49 on this
// corpus. A fair reader can object: "perhaps the vectors contradict each other, so
// nothing can pass them." That objection deserves a runnable answer, not a paragraph.
//
// This script loads conformance/subjects/reference-strict.cjs, runs it against every
// vector, and asserts FULL agreement. If any two vectors demanded contradictory
// behaviour, this cannot exit 0.
//
//   node conformance/verify-satisfiable.cjs
//
// Exit 0 = corpus satisfiable by the shipped reference implementation.
// Exit 1 = a vector disagrees (prints each one).
// Exit 2 = setup problem (missing file / bad JSON) — never reported as a vector failure.

const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const SUBJECT = path.join(HERE, 'reference-strict.cjs');
const VECTORS = path.join(HERE, 'vectors.json');

function setupFail(msg) {
  console.error('SETUP FAIL: ' + msg);
  process.exit(2);
}

if (!fs.existsSync(SUBJECT)) setupFail('missing ' + SUBJECT);
if (!fs.existsSync(VECTORS)) setupFail('missing ' + VECTORS);

let vectors;
try {
  const raw = JSON.parse(fs.readFileSync(VECTORS, 'utf8'));
  vectors = Array.isArray(raw) ? raw : raw.vectors;
} catch (e) {
  setupFail('cannot parse vectors.json: ' + e.message);
}
if (!Array.isArray(vectors) || vectors.length === 0) setupFail('vectors.json has no vectors');

let parse;
try {
  ({ parse } = require(SUBJECT));
} catch (e) {
  setupFail('cannot load subject: ' + e.message);
}
if (typeof parse !== 'function') setupFail('subject does not export parse()');

const same = (a, b) => {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  return String(a).toLowerCase() === String(b).toLowerCase();
};

const failures = [];
let agree = 0;

for (const v of vectors) {
  const id = v.id || '(no id)';
  const want = v.expect && v.expect.ok === true;
  let out = null;
  let err = null;
  try {
    out = parse(v.input);
  } catch (e) {
    err = e;
  }

  const accepted = !err;

  if (accepted !== want) {
    failures.push(id + '  accept=' + accepted + ' want=' + want +
      (err ? '  codes=[' + (err.codes || err.message) + ']' : ''));
    continue;
  }

  if (want && v.expect.fields) {
    let ok = true;
    for (const key of Object.keys(v.expect.fields)) {
      const w = v.expect.fields[key];
      if (!same(out[key], w)) {
        failures.push(id + '  field ' + key + ' want=' + JSON.stringify(w) +
          ' got=' + JSON.stringify(out[key]));
        ok = false;
        break;
      }
    }
    if (!ok) continue;
  }

  if (!want && v.expect.error_codes) {
    const got = new Set(err.codes || []);
    const missing = v.expect.error_codes.filter((c) => !got.has(c));
    if (missing.length) {
      failures.push(id + '  missing codes [' + missing.join(',') + ']');
      continue;
    }
  }

  agree++;
}

console.log('subject : ' + path.relative(process.cwd(), SUBJECT));
console.log('vectors : ' + vectors.length);
console.log('agree   : ' + agree + '/' + vectors.length);

if (failures.length) {
  console.log('\nDISAGREEMENTS (' + failures.length + '):');
  for (const f of failures) console.log('  ' + f);
  console.log('\nRESULT: corpus NOT satisfied by the reference subject.');
  process.exit(1);
}

console.log('\nRESULT: corpus is jointly satisfiable — the reference subject agrees on all ' +
  vectors.length + ' vectors.');
console.log('        No two vectors demand contradictory behaviour.');
process.exit(0);
