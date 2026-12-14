// Compare the 49 normative EIP-681 vectors against eth-url-parser@1.0.4 using
// the parser's ACTUAL schema (verified by probing): scheme, target_address,
// chain_id, function_name, parameters.{value,address,uint256}.
// Earlier run probed camelCase and reported 17 phantom FIELD-DIFFs -- my bug.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire('C:/Users/HUAWEI/workspace/xparser/');
const { parse } = require('eth-url-parser');

const V = JSON.parse(readFileSync('C:/Users/HUAWEI/workspace/eip681-kit/conformance/vectors.json', 'utf8'));
const vectors = V.vectors;
const lc = (s) => (typeof s === 'string' ? s.toLowerCase() : s);

// Pull the fields I care about out of the parser's real output shape.
function extract(o) {
  const p = (o && o.parameters) || {};
  return {
    target: lc(o && o.target_address),
    chainId: o && o.chain_id !== undefined ? String(o.chain_id) : undefined,
    fn: o && o.function_name,
    // native value lives in parameters.value; token amount in parameters.uint256
    amount: p.uint256 !== undefined ? String(p.uint256)
          : p.value !== undefined ? String(p.value) : undefined,
    recipient: lc(p.address || p.spender),
  };
}

const rows = [];
let agree = 0, disagree = 0;

for (const v of vectors) {
  const want = v.expect;
  const f = want.fields || {};
  let got = null, threw = null;
  try { got = parse(v.input); } catch (e) { threw = String((e && e.message) || e); }

  const rejected = threw !== null || !got;
  let verdict, detail = '';

  if (want.ok === false) {
    if (rejected) { verdict = 'agree-reject'; agree++; }
    else { verdict = 'PARSER-ACCEPTS-INVALID'; disagree++;
           detail = 'returns ' + JSON.stringify(extract(got)); }
  } else {
    if (rejected) { verdict = 'PARSER-REJECTS-VALID'; disagree++; detail = 'threw: ' + threw; }
    else {
      const g = extract(got);
      // Only compare fields the vector actually pins.
      if (f.target != null && g.target !== lc(f.target)) detail += 'target=' + g.target + ' want ' + f.target + '; ';
      if (f.chainId != null && String(g.chainId) !== String(f.chainId)) detail += 'chainId=' + g.chainId + ' want ' + f.chainId + '; ';
      if (f.amount != null) {
        const a = String(f.amount);
        if (g.amount !== a) detail += 'amount=' + g.amount + ' want ' + a + '; ';
      }
      if (f.isTokenTransfer === true && String(g.fn || '').toLowerCase() !== 'transfer')
        detail += 'fn=' + g.fn + ' want transfer; ';
      verdict = detail === '' ? 'agree-fields' : 'FIELD-DIFF';
      if (verdict === 'agree-fields') agree++; else disagree++;
    }
  }
  rows.push({ id: v.id, verdict, detail: detail.trim(), input: v.input });
}

const by = {};
for (const r of rows) by[r.verdict] = (by[r.verdict] || 0) + 1;

// Group the parser's bad accepts by ROOT CAUSE, not just count.
const causal = { addressLength: [], zeroAddress: [], badChainId: [], badValue: [], badFunction: [], whitespace: [] };
for (const r of rows) {
  if (r.verdict !== 'PARSER-ACCEPTS-INVALID') continue;
  const s = r.input;
  const m = s.match(/^(ethereum:)?(0x[0-9a-fA-F]+)/i);
  const addrLen = m ? m[2].length - 2 : 0;
  if (/^\s|\s$/.test(s)) causal.whitespace.push(r.id);
  else if (/^ethereum:0x0{40}\b/i.test(s)) causal.zeroAddress.push(r.id);
  else if (addrLen !== 0 && addrLen !== 40) causal.addressLength.push(r.id + '(len=' + addrLen + ')');
  else if (/\/[a-z]+\?/i.test(s)) causal.badFunction.push(r.id);
  else causal.badValue.push(r.id);
}
for (const k of Object.keys(causal)) if (!causal[k].length) delete causal[k];

console.log('=== eth-url-parser@1.0.4 vs ' + vectors.length + ' normative EIP-681 vectors ===\n');
for (const [k, n] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(3) + '  ' + k);
console.log('\nAGREE ' + agree + '/' + vectors.length + '  (' + (100 * agree / vectors.length).toFixed(1) + '%)   DISAGREE ' + disagree);

console.log('\n--- parser accepts INVALID strings, by root cause ---');
for (const [k, ids] of Object.entries(causal)) console.log('  ' + k + ' (' + ids.length + '): ' + ids.join(', '));

console.log('\n--- remaining disagreements, full detail ---');
for (const r of rows) {
  if (r.verdict.startsWith('agree')) continue;
  if (r.verdict === 'PARSER-ACCEPTS-INVALID') continue;
  console.log(r.id + '  ' + r.verdict + '\n   in:  ' + r.input + '\n   ' + r.detail);
}

writeFileSync('C:/Users/HUAWEI/workspace/eip681-kit/conformance/eth-url-parser-report.json',
  JSON.stringify({ parser: 'eth-url-parser@1.0.4', schema_used: 'target_address/chain_id/function_name/parameters',
                   vectors: vectors.length, agree, disagree, by, causal, rows }, null, 2) + '\n');
console.log('\nwrote conformance/eth-url-parser-report.json');
