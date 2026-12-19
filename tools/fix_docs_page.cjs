#!/usr/bin/env node
'use strict';
/**
 * fix_docs_page.cjs -- apply D-1 and D-2 from tools/docs-page-defects.md to
 * docs/index.html.
 *
 * WHY THIS EXISTS AS A SCRIPT
 * --------------------------
 * docs/index.html could not be edited from the sandbox: read_file truncates it at a
 * fixed offset ("4294 characters omitted") and there is no build source, so write_file
 * cannot reproduce the whole file to rewrite it. A plain in-place text transform needs
 * only the lines being removed, not the whole file.
 *
 * WHAT IT DOES (both edits are single-line deletions)
 * --------------------------------------------------
 *   D-1  delete the DEAD first assignment in the chi loop, which implements a wrong chi
 *        (missing the B[(x+2)%5] term) and is immediately overwritten by the correct line
 *   D-2  delete the unused `const padded = new Uint8Array(...)` in keccak256()
 *
 * ASSERTION-GATED, LIKE EVERYTHING ELSE IN THIS REPO
 * --------------------------------------------------
 *   * each target line must match EXACTLY ONE line, or the script aborts and writes
 *     nothing (one present, one absent => INCONSISTENT, exit 2, no write)
 *   * the CORRECT chi line must still be present exactly once after the edit
 *   * invariants (rate=136, 0x01 keccak padding, 0x80 final bit) are matched by PREFIX,
 *     not by full-line equality: a whitespace difference must not abort a good fix
 *   * byte delta must equal the exact number of bytes removed; line delta must be -2
 *   * the fixed file is re-read from disk and the same assertions re-checked before
 *     reporting success — a write that did not land is not reported as a fix
 *
 * IDEMPOTENT: targets already absent => prints ALREADY FIXED, writes nothing, exit 0.
 *
 * Usage:
 *   node tools/fix_docs_page.cjs            # apply
 *   node tools/fix_docs_page.cjs --check    # dry run, never writes
 */
const fs = require('node:fs');
const path = require('node:path');

const KIT = path.resolve(__dirname, '..');
const PAGE = path.join(KIT, 'docs', 'index.html');
const CHECK_ONLY = process.argv.includes('--check');

// Matched on TRIMMED line content, so indentation changes do not silently break the
// script into "found 0" (which would then be reported as ALREADY FIXED).
const DEAD_CHI = 'st[i] = B[i] ^ ((~B[((x + 1) % 5) + 5 * y]) & MASK64) ^ 0n;';
const CORRECT_CHI = 'st[i] = (B[i] ^ ((~B[((x + 1) % 5) + 5 * y]) & B[((x + 2) % 5) + 5 * y])) & MASK64;';
const PADDED_PREFIX = 'const padded = new Uint8Array(';

const countByTrimmed = (lines, pred) => lines.filter((l) => pred(l.trim())).length;

function die(msg, code = 2) {
  console.error(`ABORT: ${msg}`);
  console.error('Nothing was written.');
  process.exit(code);
}

const src = fs.readFileSync(PAGE, 'utf8');
const eol = src.includes('\r\n') ? '\r\n' : '\n';
const lines = src.split(/\r?\n/);
const beforeBytes = Buffer.byteLength(src, 'utf8');
const beforeLines = lines.length;

const nDead = countByTrimmed(lines, (t) => t === DEAD_CHI);
const nPad = countByTrimmed(lines, (t) => t.startsWith(PADDED_PREFIX));
const nCorrect = countByTrimmed(lines, (t) => t === CORRECT_CHI);

console.log(`docs/index.html: ${beforeBytes} bytes, ${beforeLines} lines`);
console.log(`  D-1 dead chi line      found ${nDead} (want 1)`);
console.log(`  D-2 unused padded line found ${nPad} (want 1)`);
console.log(`  correct chi line       found ${nCorrect} (want 1, must stay 1)`);

if (nDead === 0 && nPad === 0) {
  console.log('ALREADY FIXED: neither target line is present. Nothing to do.');
  // Still insist the correct chi line is there: "both targets gone AND the fix gone"
  // would mean someone deleted the whole loop.
  if (nCorrect !== 1) die(`ALREADY FIXED but the correct chi line appears ${nCorrect} times — inspect the page`);
  process.exit(0);
}
if (nDead !== 1 || nPad !== 1) {
  die(`INCONSISTENT STATE: dead chi=${nDead}, padded=${nPad}. Both should be 1 `
    + '(or both 0 when already fixed). Refusing a partial edit.');
}
if (nCorrect !== 1) die(`the CORRECT chi line appears ${nCorrect} times — refusing to edit a file I do not understand`);

// Counted invariants that must not move. PREFIX match on purpose: these lines carry
// trailing comments, and a whitespace difference must not abort a valid fix.
const MUST_STAY = [
  ['keccak 0x01 domain separator', (t) => t.startsWith('buf[bytes.length] ^= 0x01;')],
  ['keccak 0x80 final bit', (t) => t.startsWith('buf[buf.length - 1] ^= 0x80;')],
  ['rate = 136', (t) => t.startsWith('const rate = 136;')],
];
for (const [label, pred] of MUST_STAY) {
  const n = countByTrimmed(lines, pred);
  console.log(`  invariant ${label}: found ${n}`);
  if (n !== 1) die(`invariant "${label}" appears ${n} times (expected 1) — page changed shape; re-read it before transforming`);
}

const removed = [];
const kept = [];
for (const l of lines) {
  const t = l.trim();
  if (t === DEAD_CHI) { removed.push(l); continue; }               // D-1
  if (t.startsWith(PADDED_PREFIX)) { removed.push(l); continue; }   // D-2
  kept.push(l);
}

if (removed.length !== 2) die(`expected to remove 2 lines, would remove ${removed.length}`);

const out = kept.join(eol);
// each removed line also took its own EOL with it
const removedBytes = removed.reduce((n, l) => n + Buffer.byteLength(l, 'utf8') + Buffer.byteLength(eol, 'utf8'), 0);
const afterBytes = Buffer.byteLength(out, 'utf8');
const afterLines = kept.length;

if (beforeBytes - afterBytes !== removedBytes) {
  die(`byte delta ${beforeBytes - afterBytes} != bytes removed ${removedBytes}`);
}
if (beforeLines - afterLines !== 2) die(`line delta ${beforeLines - afterLines} != 2`);

console.log(`\nplan: remove ${removed.length} lines (${removedBytes} bytes)`);
for (const l of removed) console.log(`  - ${l.trim().slice(0, 90)}${l.trim().length > 90 ? '...' : ''}`);
console.log(`  ${beforeBytes} -> ${afterBytes} bytes, ${beforeLines} -> ${afterLines} lines`);

if (CHECK_ONLY) { console.log('\n--check: dry run, nothing written.'); process.exit(0); }

fs.writeFileSync(PAGE, out, 'utf8');

// Re-read from disk: a write that did not land is not a fix.
const back = fs.readFileSync(PAGE, 'utf8');
const backLines = back.split(/\r?\n/);
const bDead = countByTrimmed(backLines, (t) => t === DEAD_CHI);
const bPad = countByTrimmed(backLines, (t) => t.startsWith(PADDED_PREFIX));
const bCorrect = countByTrimmed(backLines, (t) => t === CORRECT_CHI);
const bBytes = Buffer.byteLength(back, 'utf8');

console.log('\nre-read from disk:');
console.log(`  dead chi=${bDead} (0)  padded=${bPad} (0)  correct chi=${bCorrect} (1)  bytes=${bBytes} (${afterBytes})`);
if (bDead !== 0 || bPad !== 0 || bCorrect !== 1 || bBytes !== afterBytes) {
  console.error('FAIL: the file on disk does not match what was intended.');
  process.exit(1);
}
console.log('\nFIXED: D-1 and D-2 applied. Next: node tools/verify_docs_page.mjs');
