// Offline proof of the D6 guards. No network. Each case is a real accident from my
// own record, so the suite cannot pass by testing nothing.
import { selectTarget, dedupCheck, norm, similarity, isSelfAuthored, ME_DEFAULT }
  from './d6-guards.mjs';

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   ' + extra : '')); }
};

const me = ME_DEFAULT;
const other = { login: 'brunobar79' };
const item = (n, title, user, pr = false, body = '') =>
  ({ number: n, title, body, user, pull_request: pr ? { url: 'x' } : undefined });

console.log('=== 1. the 2026-12-14 mistarget: self-authored thread must not be a candidate ===');
{
  // Exactly the state I faced: 3 open items, all mine, one on-topic.
  const items = [
    item(21, 'fix: reject over-length hex addresses instead of truncating them', { login: me }, true),
    item(20, 'Silent address truncation for over-length hex addresses (41-64 digits)', { login: me }),
    item(19, 'fix: parse() compared the URI scheme case-sensitively', { login: me }, true),
  ];
  const r = selectTarget(items, me);
  t('returns skip, not a target', !r.target && !!r.skip, JSON.stringify(r));
  t('reason names self-authorship', /authored by me/i.test(r.skip || ''), r.skip);
  t('does NOT pick #21 (the actual mistake)', r.target === undefined);
}

console.log('\n=== 2. a real maintainer thread IS selected ===');
{
  const items = [
    item(21, 'fix: reject over-length hex addresses instead of truncating them', { login: me }, true),
    item(13, 'Multiple parameters of same type overwrite key', other),
  ];
  const r = selectTarget(items, me);
  t('target is #13', r.target && r.target.number === 13, JSON.stringify(r.target && r.target.number));
  t('skips my PR #21', !r.target || r.target.number !== 21);
}

console.log('\n=== 3. off-topic maintainer thread is rejected ===');
{
  const items = [item(16, 'Bump minimist from 1.2.5 to 1.2.8', other, true)];
  const r = selectTarget(items, me);
  t('skip: not on topic', !r.target && /topic/i.test(r.skip), r.skip);
}

console.log('\n=== 4. case-insensitive self detection (login case must not evade the guard) ===');
{
  t('upper-case login detected as self', isSelfAuthored(item(1, 'x', { login: '469536968-SVG' }), me));
  t('different login not self', !isSelfAuthored(item(1, 'x', other), me));
  t('missing user object is not self (no crash)', !isSelfAuthored({ number: 1, title: 'x' }, me));
}

console.log('\n=== 5. dedup: normalization, not exact match (the 2026-09-28 accident) ===');
{
  // The real accident: one trailing newline made exact match miss.
  const posted = 'Line one.\nLine two.\nEnd.\n\n';
  const retry = 'Line one.\nLine two.\nEnd.';
  t('normalized equal despite newline diff', norm(posted) === norm(retry));
  t('similarity > 0.6', similarity(posted, retry) > 0.6);
  const d = dedupCheck([{ id: 5862770180, user: { login: me }, body: posted }], retry, me);
  t('dedup ABORTS on near-duplicate', !!d.abort, JSON.stringify(d));
  t('abort names the original id', d.id === 5862770180);
}

console.log('\n=== 6. dedup: whitespace-only variants of the same body all abort ===');
{
  const base = '## Title\n\nSome paragraph.\n\n- a\n- b';
  const variants = [
    base + '\n',
    base + '\n\n',
    base.replace(/\n/g, '\r\n'),
    '  ' + base,
    base.replace(/\n\n/g, '\n'),
  ];
  const d0 = dedupCheck([{ id: 1, user: { login: me }, body: base }], base, me);
  t('identical body aborts', !!d0.abort);
  for (const v of variants) {
    const d = dedupCheck([{ id: 1, user: { login: me }, body: base }], v, me);
    t('variant aborts: ' + JSON.stringify(v.slice(-6)), !!d.abort);
  }
}

console.log('\n=== 7. dedup: a genuinely different body proceeds ===');
{
  const existing = 'Thanks, fixed in 7a2504de3c.';
  const fresh = '## New finding\n\nSilent truncation of over-length addresses.';
  const d = dedupCheck([{ id: 9, user: { login: me }, body: existing }], fresh, me);
  t('no abort for unrelated body', !d.abort, JSON.stringify(d));
  t('counts mine on thread', d.mineOnThread === 1);
}

console.log('\n=== 8. dedup ignores OTHER people\'s comments ===');
{
  const theirs = 'I think this is a parser bug, unrelated long text about addresses here.';
  const d = dedupCheck([{ id: 5, user: other, body: theirs }], theirs, me);
  t('does not abort on someone else\'s text', !d.abort, JSON.stringify(d));
  t('mineOnThread is 0', d.mineOnThread === 0);
}

console.log('\n=== 9. empty input handling ===');
{
  t('empty list -> skip', !!selectTarget([], me).skip);
  t('null -> skip, no throw', !!selectTarget(null, me).skip);
  t('norm(undefined) is empty string', norm(undefined) === '');
  t('norm(null) is empty string', norm(null) === '');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
