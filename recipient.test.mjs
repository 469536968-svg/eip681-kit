// Regression test for the `recipient` normalisation defect.
//
// THE DEFECT: parse() assigned out.recipient only inside the isTransfer branch,
// so every NATIVE payment returned recipient === null while its real recipient sat
// in `target`. A consumer writing `if (r.ok) sendTo(r.recipient)` got null; one
// falling back to `target` on the ERC-20 path would pay the TOKEN CONTRACT.
//
// These tests fail on the pre-fix code and pass after. The first assertion is the
// one that was broken; the rest exist so a "fix" that sets recipient unconditionally
// (and therefore breaks the token path) cannot pass.
import { parse, nativeTransfer, erc20Transfer } from 'file:///C:/Users/HUAWEI/workspace/eip681-kit/eip681.mjs';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : `\n       got:  ${JSON.stringify(got)}\n       want: ${JSON.stringify(want)}`));
};
const ok_ = (name, v) => eq(name, !!v, true);

const RECIP  = '0x1111111111111111111111111111111111111111';
const TOKEN  = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const PAYEE  = '0x2222222222222222222222222222222222222222';

// ---- 1. native: recipient IS the target (this is what was broken) --------
const nUri = nativeTransfer({ to: RECIP, chainId: 8453, wei: 1000000000000000000n }).uri;
const n = parse(nUri);
ok_('native parse ok', n.ok);
eq ('native recipient === target', n.recipient, RECIP);
eq ('native isTokenTransfer false', n.isTokenTransfer, false);
eq ('native target === recipient address', n.target, RECIP);

// ---- 2. native WITHOUT a value: recipient must still be set --------------
const nBare = parse('ethereum:' + RECIP + '@1');
ok_('native-no-value parse ok', nBare.ok);
eq ('native-no-value recipient === target (regression case)', nBare.recipient, RECIP);

// ---- 3. ERC-20: recipient is ?address=, NOT the target ------------------
const eUri = erc20Transfer({ token: TOKEN, to: PAYEE, chainId: 8453, amount: 1000000n }).uri;
const e = parse(eUri);
ok_('erc20 parse ok', e.ok);
eq ('erc20 recipient === ?address=', e.recipient, PAYEE);
eq ('erc20 target is the token contract', e.target, TOKEN);
eq ('erc20 isTokenTransfer true', e.isTokenTransfer, true);
eq ('erc20 recipient is NOT the token', e.recipient === e.target, false);

// ---- 4. A REJECTED parse must not hand out a usable recipient -----------
// An erroring parse carrying a recipient is the exact footgun the module warns
// about, so recipient must be null and the value only under .rejected
const badChecksum = '0x' + 'AbC'.repeat(13) + 'a'; // mixed case, wrong EIP-55
const bad = parse('ethereum:' + badChecksum + '@1');
eq ('bad-checksum parse rejected', bad.ok, false);
eq ('bad-checksum recipient is null', bad.recipient, null);
eq ('bad-checksum target is null', bad.target, null);
ok_('bad-checksum keeps the value under .rejected only', bad.rejected && bad.rejected.recipient !== undefined);

// ---- 5. No target at all: null, and no throw -----------------------------
const none = parse('ethereum:?value=1');
eq ('no-target rejected', none.ok, false);
eq ('no-target recipient null', none.recipient, null);

// ---- 6. The invariant that makes the field safe to trust ---------------
// For every parse: recipient non-null <=> parse ok AND a recipient was named.
for (const u of [nUri, eUri, 'ethereum:' + RECIP + '@1', badChecksum && 'ethereum:' + badChecksum + '@1', 'ethereum:?value=1']) {
  const r = parse(u);
  if (r.ok) {
    ok_('ok parse always yields a recipient: ' + u.slice(0, 34), r.recipient !== null);
  } else {
    eq ('!ok parse never yields a recipient: ' + u.slice(0, 34), r.recipient, null);
  }
}

console.log(`\nRESULT ${pass} pass, ${fail} fail`);
if (pass + fail < 15) { console.log('REFUSING: too few assertions ran'); process.exit(2); }
process.exit(fail === 0 ? 0 : 1);
