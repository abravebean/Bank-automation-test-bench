#!/usr/bin/env node
// Refreshes file:line for every bug in public/showcase/data/bug-hunter.json from a local checkout of the target.
// Usage: node scripts/locate-bugs.js --repo ../applypilot [--commit <sha>]
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { locate } = require('../lib/explorer/locate');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const repo = arg('repo');
if (!repo) { console.error('usage: locate-bugs.js --repo <checkout of the target>'); process.exit(2); }
const file = path.join(__dirname, '../public/showcase/data/bug-hunter.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const commit = arg('commit') ?? execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
let missing = 0;
for (const b of data.bugs) {
  const hit = locate(repo, b.locate);
  if (hit) b.where = hit; else { missing++; console.warn(`${b.id}: pattern not found: ${b.locate.pattern}`); }
}
data.locatedAt = commit;
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
console.log(`located ${data.bugs.length - missing}/${data.bugs.length} bugs at ${commit}`);
process.exit(missing ? 1 : 0);
