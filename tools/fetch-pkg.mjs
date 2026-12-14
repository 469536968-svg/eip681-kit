// Fetch a package tarball straight from registry.npmjs.org and lay it out as
// node_modules/<name>, without npm on PATH. Then it is require-able.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
const name = process.argv[2];
if (!name) { console.error('usage: fetch-pkg.mjs <name> [version]'); process.exit(2); }
const want = process.argv[3] || 'latest';

const meta = await (await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`)).json();
const ver = want === 'latest' ? meta['dist-tags'].latest : want;
const info = meta.versions[ver];
if (!info) { console.error('ABORT: version ' + ver + ' not found'); process.exit(1); }

console.log('package  ' + name);
console.log('version  ' + ver);
console.log('tarball  ' + info.dist.tarball);
console.log('integrity ' + String(info.dist.integrity).slice(0, 40));
console.log('main     ' + (info.main || 'index.js'));

const buf = Buffer.from(await (await fetch(info.dist.tarball)).arrayBuffer());
console.log('bytes    ' + buf.length);
const tar = 'C:/Users/HUAWEI/workspace/xparser/_pkg.tgz';
writeFileSync(tar, buf);

const dir = 'C:/Users/HUAWEI/workspace/xparser/node_modules/' + name;
mkdirSync(dir, { recursive: true });
console.log('extract -> ' + dir);
console.log('(extraction is done by the caller with tar --strip-components=1)');
console.log('TARBALL=' + tar);
console.log('DIR=' + dir);
