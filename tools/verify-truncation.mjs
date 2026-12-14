// Verify the headline claim before publishing it: does eth-url-parser SILENTLY
// TRUNCATE an over-length address into a plausible-looking different address?
// If yes, that is a funds-losing defect. If no, my report must not say so.
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/HUAWEI/workspace/xparser/');
const { parse } = require('eth-url-parser');

const base = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359'; // 40 hex chars, valid
console.log('base length (hex chars): ' + (base.length - 2));

const cases = [
  base + '0',          // 41 -> if truncated to base, silent drop
  base + '00',         // 42
  base + 'deadbeef',   // 48
  base.slice(0, -4),   // 36 -> too short
  base.slice(2),       // 38, no 0x
];

for (const c of cases) {
  const uri = 'ethereum:' + c + '@1';
  let out = null, err = null;
  try { out = parse(uri); } catch (e) { err = String(e.message || e); }
  if (err) { console.log('len=' + String(c.length - (c.startsWith('0x') ? 2 : 0)).padStart(2) +
                        '  REJECTED: ' + err); continue; }
  const got = out && out.target_address;
  const gotLen = typeof got === 'string' ? got.length - 2 : -1;
  const truncated = typeof got === 'string' && got.toLowerCase() === base.toLowerCase() && c.toLowerCase() !== base.toLowerCase();
  console.log('len=' + String(c.length - (c.startsWith('0x') ? 2 : 0)).padStart(2) +
              '  accepted -> target=' + got + ' (hexlen ' + gotLen + ')' +
              (truncated ? '   <<< SILENTLY TRUNCATED TO A DIFFERENT ADDRESS' : ''));
}

console.log('\n--- zero address ---');
try { console.log(JSON.stringify(parse('ethereum:0x' + '0'.repeat(40) + '@1'))); }
catch (e) { console.log('rejected: ' + e.message); }

console.log('\n--- precision: 2^256-1 as ?value ---');
const max = ((1n << 256n) - 1n).toString();
console.log('input : ' + max);
try { const o = parse('ethereum:' + base + '@1?value=' + max);
      const v = o && o.parameters && o.parameters.value;
      console.log('output: ' + v + '   type=' + typeof v);
      console.log('exact : ' + (String(v) === max));
      console.log('relErr: ' + (Math.abs(Number(v) - Number(max)) / Number(max)));
} catch (e) { console.log('rejected: ' + e.message); }
