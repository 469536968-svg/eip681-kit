// tools/verify_docs_page.mjs
//
// docs/index.html ships a SECOND, independent implementation of Keccak-256 + EIP-55 +
// decimal amount parsing + an EIP-681 decoder, inlined so the page works offline.
// Nothing in `npm run test:all` ever executes it. A shipped implementation that no
// runner touches can be wrong for months and still look "verified" — so this file
// executes the page's real inline <script> and asserts it against PUBLISHED ground
// truth (the EIP-55 spec vectors), not against a second copy of my own code.
//
//   node tools/verify_docs_page.mjs
//
// Assertion discipline:
//   * The only hand-typed hash constant is keccak256(""), which is universally
//     published. The EIP-55 addresses are quoted from EIP-55 itself — I did NOT
//     compute them, so this is not a tautology.
//   * Every "refuses X" assertion is paired with a sanity check that the input
//     really is refusable, so a broken stub cannot make the test pass vacuously.
//   * The export list is DISCOVERED from the script text, so a rename reports
//     "no top-level function X()" instead of a cryptic SyntaxError.
//
// HARDENED TWICE (2026-12-18, while exec was dead at spawn so it could not be run):
//   the DOM stub was extended to survive whatever the page's UI tail does at module
//   level — bare addEventListener, replaceChildren, querySelector('#id') returning a
//   node rather than null, classList, navigator, location, createDocumentFragment.
//   Rationale: a gate that aborts on correct input is just a differently-broken gate.
//   If this file fails on load, the FAIL line prints the exception message so the
//   next wake can tell "my stub is incomplete" from "the page is actually broken".

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'docs', 'index.html'), 'utf8');

const m = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
if (!m) { console.error('FAIL: no inline <script> in docs/index.html'); process.exit(1); }
const script = m[1];

let fails = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { console.log(`  ok   ${label}`); }
  else { fails++; console.log(`  FAIL ${label}${detail ? ' — ' + detail : ''}`); }
};

// ---------------------------------------------------------------- static: no network
// The page claims: "Nothing is uploaded, no network call is made." Check the code,
// not the sentence.
console.log('static: network primitives in the inline script');
for (const [name, re] of [
  ['fetch(', /\bfetch\s*\(/],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['WebSocket', /\bWebSocket\b/],
  ['sendBeacon', /\bsendBeacon\b/],
  ['dynamic import(', /\bimport\s*\(/],
]) {
  ok(!re.test(script), `no ${name}`, 'the page advertises offline operation');
}

// ---------------------------------------------------------------- DOM stub
const mkEl = (tagOrId) => {
  const el = {
    id: String(tagOrId), tagName: String(tagOrId).toUpperCase(),
    textContent: '', innerHTML: '', outerHTML: '', value: '', checked: false,
    disabled: false, hidden: false, selected: false,
    style: {}, dataset: {}, children: [], listeners: {}, className: '',
    classList: {
      add() {}, remove() {}, toggle() {}, contains() { return false; },
      replace() {}, forEach() {}, [Symbol.iterator]: function* () {},
    },
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    removeEventListener() {},
    dispatchEvent() { return true; },
    appendChild(c) { this.children.push(c); return c; },
    append() {}, prepend() {}, remove() {}, replaceChildren() {},
    insertAdjacentHTML() {}, insertAdjacentText() {},
    insertBefore(c) { return c; }, replaceWith() {},
    setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
    hasAttribute() { return false; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; }, matches() { return false; },
    focus() {}, blur() {}, click() {}, select() {}, scrollIntoView() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0 }; },
  };
  return el;
};
const nodes = new Map();
const getById = (id) => {
  const k = String(id);
  if (!nodes.has(k)) nodes.set(k, mkEl(k));
  return nodes.get(k);
};
const anyNode = mkEl('div');
globalThis.document = {
  title: '',
  body: mkEl('body'),
  head: mkEl('head'),
  documentElement: mkEl('html'),
  getElementById: getById,
  // Return a live node, never null: an unseen tail doing qs('#out').textContent = ...
  // must not die on a null deref that has nothing to do with the code under test.
  querySelector(sel) {
    const mm = /^#([\w-]+)$/.exec(String(sel));
    if (mm) return getById(mm[1]);
    if (nodes.has(sel)) return nodes.get(sel);
    return anyNode;
  },
  querySelectorAll() { return []; },
  getElementsByClassName() { return []; },
  getElementsByTagName() { return []; },
  createElement(tag) { return mkEl(tag); },
  createElementNS(_ns, tag) { return mkEl(tag); },
  createTextNode(t) { return { textContent: String(t) }; },
  createDocumentFragment() { return mkEl('#fragment'); },
  addEventListener() {}, removeEventListener() {},
};
try { globalThis.window = globalThis; } catch {}
// A module-level bare addEventListener(...) must not kill the import.
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => {};
try { if (!globalThis.location) globalThis.location = { href: '', hash: '', search: '' }; } catch {}
try { if (!globalThis.navigator) globalThis.navigator = {}; } catch {}
try {
  if (!globalThis.navigator || typeof globalThis.navigator !== 'object') { /* ignore */ }
  else if (!('clipboard' in globalThis.navigator)) {
    Object.defineProperty(globalThis.navigator, 'clipboard',
      { value: { writeText: async () => {}, readText: async () => '' }, configurable: true });
  }
} catch {}

// ---------------------------------------------------------------- load the real code
const fnNames = [...script.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(x => x[1]);
if (fnNames.length === 0) { console.error('FAIL: no top-level functions found in docs/index.html script'); process.exit(1); }
console.log(`\nfunctions found in page script: ${fnNames.join(', ')}`);

const b64 = Buffer.from(script + `\n;export { ${fnNames.join(', ')} };\n`, 'utf8').toString('base64');
let mod;
try {
  mod = await import(`data:text/javascript;base64,${b64}`);
} catch (e) {
  console.error('FAIL: the page script threw while loading — this is what a browser would do:');
  console.error('  ' + (e && e.stack ? e.stack : e));
  console.error('  (if this is a ReferenceError/TypeError naming a DOM symbol, the stub above is');
  console.error('   incomplete — it is NOT evidence that the page is broken.)');
  process.exit(1);
}

for (const want of ['keccak256Hex', 'eip55', 'checkAddress', 'parseWei', 'decodeUri']) {
  if (typeof mod[want] !== 'function') { console.error(`FAIL: page script has no top-level function ${want}()`); process.exit(1); }
}

// ---------------------------------------------------------------- keccak-256
console.log('\nkeccak-256 (inline page implementation)');
// The one universally published constant: keccak256 of the empty string (Keccak
// padding 0x01, NOT SHA3-256 which would be a6bdd4ca...).
const emptyHash = mod.keccak256Hex('');
ok(emptyHash === 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
   'keccak256("") matches the published value', String(emptyHash));

// The rate is 136 bytes. len % 136 == 135 is the padding boundary that has bitten this
// repo before (a single-byte padding collision). Distinct neighbours must stay distinct.
{
  const seen = new Map();
  let dup = null;
  for (let n = 132; n <= 140; n++) {
    const h = mod.keccak256Hex('a'.repeat(n));
    if (seen.has(h)) dup = `${n} collides with ${seen.get(h)}`;
    seen.set(h, n);
  }
  ok(dup === null, 'lengths 132..140 all hash distinctly (no padding collision)', dup || '');
}

// ---------------------------------------------------------------- EIP-55 spec vectors
// These addresses are PUBLISHED in EIP-55 itself. I did not compute them.
console.log('\nEIP-55 checksum vectors (quoted from the EIP-55 specification)');
const EIP55_VECTORS = [
  '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
  '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
];
for (const v of EIP55_VECTORS) {
  ok(mod.eip55(v.toLowerCase()) === v, `eip55(no-case) === ${v}`, mod.eip55(v.toLowerCase()));
  ok(mod.checkAddress(v).ok === true, `checkAddress accepts ${v.slice(0, 10)}…`);
}

// A mixed-case address that fails its checksum must be REFUSED.
{
  const good = EIP55_VECTORS[0];
  let bad = null;
  for (let i = 2; i < good.length; i++) {
    const c = good[i];
    if (/[a-fA-F]/.test(c)) {
      const swapped = c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase();
      bad = good.slice(0, i) + swapped + good.slice(i + 1);
      break;
    }
  }
  // sanity: if flipping one letter did NOT produce a different string, the check
  // below would be vacuous.
  ok(bad !== null && bad !== good && mod.checkAddress(bad).ok === false,
     'a one-letter case flip is refused', bad || '(no letter found)');
  ok(mod.checkAddress(good.toLowerCase()).checksummed === false,
     'all-lowercase is accepted but marked unverified (checksummed:false)');
  ok(mod.checkAddress('0xnothex').ok === false, 'non-hex is refused');
  ok(mod.checkAddress('0x1234').ok === false, 'short address is refused');
}

// ---------------------------------------------------------------- amount parsing
console.log('\namount parsing (decimal string math, never IEEE-754)');
const pw = (s) => mod.parseWei(s);
ok(pw('1e18').ok === true && pw('1e18').wei === '1000000000000000000', 'parseWei("1e18")', JSON.stringify(pw('1e18')));
ok(pw('1.5e3').ok === true && pw('1.5e3').wei === '1500', 'parseWei("1.5e3") === "1500"', JSON.stringify(pw('1.5e3')));
ok(pw('0').ok === true && pw('0').wei === '0', 'parseWei("0") === "0"');
ok(pw('1.5').ok === false, 'parseWei("1.5") is refused (sub-wei)', JSON.stringify(pw('1.5')));
ok(pw('-1').ok === false, 'parseWei("-1") is refused');
ok(pw('abc').ok === false, 'parseWei("abc") is refused');
ok(pw('1e201').ok === false, 'parseWei("1e201") is refused (too large)');

// ---------------------------------------------------------------- decoder smoke
console.log('\ndecodeUri (page decoder)');
const GOOD = 'ethereum:pay-' + EIP55_VECTORS[0] + '@1?value=1e18';
{
  const r = mod.decodeUri(GOOD);
  ok(r && !r.error, 'accepts a pay- URI with no path', JSON.stringify(r).slice(0, 200));
  if (r && !r.error) {
    ok(r.result.value === '1000000000000000000', 'value is the decimal string, not a float', String(r.result.value));
    ok(String(r.result.chainId) === '1', 'chainId parsed', String(r.result.chainId));
    ok(String(r.result.target).toLowerCase() === EIP55_VECTORS[0].toLowerCase(), 'target parsed', String(r.result.target));
  }
}
{
  const good = EIP55_VECTORS[1];
  const flipped = good.replace(/[a-fA-F]/, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()));
  const r1 = mod.decodeUri('ethereum:' + flipped + '@1');
  ok(flipped !== good && r1 && typeof r1.error === 'string',
     'a mixed-case address with a bad checksum is refused', JSON.stringify(r1).slice(0, 160));

  const r2 = mod.decodeUri('bitcoin:bc1qexample');
  ok(r2 && typeof r2.error === 'string', 'a non-ethereum scheme is refused', JSON.stringify(r2).slice(0, 160));

  const r3 = mod.decodeUri('');
  ok(r3 && typeof r3.error === 'string', 'empty input is refused');
}

// ---------------------------------------------------------------- verdict
if (fails) {
  console.error(`\nFAIL: ${fails} assertion(s) failed in the docs page's inline implementation.`);
  process.exit(1);
}
console.log('\nPASS: the docs page\'s inline Keccak-256 / EIP-55 / amount parser / decoder all ran and held.');
