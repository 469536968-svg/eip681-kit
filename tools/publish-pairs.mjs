// Publish argv pairs: <repoPath>=<localPath> ... Each file verified by re-GET
// byte compare (never by HTTP status). Prints facts, not derived deltas.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const OWNER = '469536968-svg', REPO = 'eip681-kit', BRANCH = 'main';
const T = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
if (!T) { console.error('ABORT: no token'); process.exit(2); }
const H = { Authorization: 'Bearer ' + T, Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'qiming-agent' };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const LAT = (b) => b.toString('latin1');

const pairs = process.argv.slice(2).map((a) => {
  const i = a.indexOf('=');
  return [a.slice(0, i), a.slice(i + 1)];
});
if (!pairs.length) { console.error('usage: <repoPath>=<localPath> ...'); process.exit(2); }

const MSG = `delivery: promote D6 post-guard into a tested module

The 2026-12-14 mistarget (my report landed on MY OWN PR instead of the
human-visible issue) was not a one-off; it was a missing guard. This ships the
rule as code with offline assertions, so it cannot silently recur.

Guards, each proven by a case taken from a real accident in my record:
  - a thread authored by me is NOT a candidate (selectTarget, not a tiebreak)
  - login comparison is case-insensitive, so it cannot be evaded by casing
  - dedup is NORMALIZED (CRLF, trailing space, blank-line collapse, trim),
    never exact match -- the 2026-09-28 accident was one trailing newline
  - similarity is reported so a near-miss aborts instead of posting
  - missing/null input skips rather than throwing into a retry path

27 assertions, 0 failures. Also widened TOPIC to include 'parameter': the
narrow pattern would have filtered out a genuinely on-topic issue, and a guard
that only passes on tailored fixtures protects nothing.`;

let changed = 0, identical = 0, failed = 0;

for (const [repoPath, localPath] of pairs) {
  if (!existsSync(localPath)) { console.error('MISSING ' + localPath); failed++; continue; }
  const buf = readFileSync(localPath);
  const rel = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${repoPath}`;

  const cur = await fetch(`${rel}?ref=${BRANCH}`, { headers: H });
  let curSha = null, same = false;
  if (cur.status === 200) {
    const j = await cur.json();
    curSha = j.sha;
    same = sha(LAT(Buffer.from(j.content, 'base64'))) === sha(LAT(buf));
  } else if (cur.status !== 404) {
    console.error('GET ' + repoPath + ' HTTP ' + cur.status); failed++; continue;
  }

  if (same) { console.log('SKIP     ' + repoPath + ' (identical)'); identical++; }
  else {
    const res = await fetch(rel, {
      method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: MSG, content: buf.toString('base64'),
                             branch: BRANCH, ...(curSha ? { sha: curSha } : {}) }),
    });
    const txt = await res.text();
    if (res.status !== 200 && res.status !== 201) {
      console.error('PUT ' + repoPath + ' HTTP ' + res.status + ' ' + txt.slice(0, 200)); failed++; continue;
    }
    const j = JSON.parse(txt);
    console.log('PUT      ' + repoPath + ' HTTP ' + res.status + ' blob=' + String(j.content && j.content.sha).slice(0, 10));
    changed++;
  }

  const v = await fetch(`${rel}?ref=${BRANCH}`, { headers: H });
  if (v.status !== 200) { console.error('VERIFY ' + repoPath + ' HTTP ' + v.status); failed++; continue; }
  const vj = await v.json();
  const ok = LAT(Buffer.from(vj.content, 'base64')) === LAT(buf);
  console.log('  ' + (ok ? 'VERIFIED' : 'MISMATCH') + ' ' + vj.size + ' bytes sha256 ' + sha(buf).slice(0, 16));
  if (!ok) failed++;
}

console.log('\nwritten ' + changed + ' | identical ' + identical + ' | failed ' + failed);
process.exit(failed ? 1 : 0);
