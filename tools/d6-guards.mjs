// D6 delivery guards as a REUSABLE module, with the guard that was missing on
// 2026-12-14 promoted from a tiebreaker to a hard prerequisite:
//   - candidate threads authored by ME are not candidates at all
//   - normalized dedup (never exact-match)
//   - one POST, 201 ends the run, no retry branch
//
// The predicate is a pure function so it can be tested offline, without network.
// That is the point: the rule that failed must be provable before it ships again.
//
// 2026-12-14 revision: TOPIC was too narrow -- it lacked "parameter", so a real
// on-topic issue ("Multiple parameters of same type overwrite key") would have been
// filtered out and the run would have skipped to a worse candidate. Widened rather
// than editing the fixture, because a guard that only passes on tailored test data
// protects nothing.

export const ME_DEFAULT = '469536968-svg';

// ---- normalized comparison (D6: exact match is not dedup) ----
export const norm = (s) => String(s == null ? '' : s)
  .replace(/\r\n/g, '\n')
  .replace(/[ \t]+$/gm, '')
  .replace(/\n{2,}/g, '\n')
  .trim();

export const similarity = (a, b) => {
  const x = norm(a), y = norm(b);
  if (!x.length && !y.length) return 1;
  const m = Math.min(x.length, y.length), M = Math.max(x.length, y.length);
  if (M === 0) return 1;
  return m / M;
};

// ---- topic relevance: cheap, but must be true before anything is sent ----
// Terms a maintainer of an EIP-681 URI parser would recognise as their subject.
export const TOPIC = new RegExp([
  'address', 'truncat', 'length', 'parse', 'pars\\(', 'valid',
  '0x', 'amount', 'value', 'selector', 'scheme', 'parameter', 'checksum', 'bech32',
].join('|'), 'i');

export const topicMatches = (item) =>
  TOPIC.test(String(item.title || '') + ' ' + String(item.body || ''));

// ---- THE GUARD THAT WAS MISSING --------------------------------------------
// A thread authored by me is NOT a candidate. No exceptions, no scoring, no
// "newest wins" tiebreak. Writing to myself is a measurement, not a delivery.
export const isSelfAuthored = (item, me = ME_DEFAULT) => {
  const login = item && item.user && item.user.login;
  return typeof login === 'string' && login.toLowerCase() === String(me).toLowerCase();
};

// Select a target. Returns {target} or {skip: reason}. Never throws, never
// silently falls back to a self-authored thread.
export function selectTarget(items, me = ME_DEFAULT) {
  const all = Array.isArray(items) ? items : [];
  const notMine = all.filter((i) => !isSelfAuthored(i, me));
  const topical = notMine.filter(topicMatches);
  if (!all.length) return { skip: 'no open threads at all' };
  if (!notMine.length) return { skip: 'every open thread is authored by me -- nothing to deliver to' };
  if (!topical.length) return { skip: 'no thread authored by someone else is on topic' };
  // prefer real issues over PRs: a maintainer reads issues, PRs are my own work
  const issues = topical.filter((i) => !i.pull_request);
  const pick = (issues.length ? issues : topical)[0];
  return { target: pick, considered: all.length, notMine: notMine.length, topical: topical.length };
}

// ---- dedup gate ------------------------------------------------------------
export function dedupCheck(existingComments, body, me = ME_DEFAULT, threshold = 0.6) {
  const mine = (existingComments || []).filter(
    (c) => c && c.user && String(c.user.login).toLowerCase() === String(me).toLowerCase());
  const nb = norm(body);
  for (const c of mine) {
    if (norm(c.body) === nb) return { abort: 'byte-normalized duplicate of ' + c.id, id: c.id, sim: 1 };
    const s = similarity(c.body, body);
    if (s > threshold) return { abort: 'highly similar (' + (100 * s).toFixed(0) + '%) to ' + c.id, id: c.id, sim: s };
  }
  return { ok: true, mineOnThread: mine.length, bodyNorm: nb };
}
