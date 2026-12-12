import { test, expect } from '@playwright/test';
import * as path from 'node:path';
import * as fs from 'node:fs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { locate } = require('../../lib/explorer/locate');

const repo = path.join(__dirname, '../..');

test('locate pins a pattern to file:line, and returns null when it is gone', () => {
  const hit = locate(repo, { pattern: 'function locate(repoDir', path: 'lib/explorer' });
  expect(hit).toEqual({ file: 'lib/explorer/locate.js', line: 5 });
  expect(locate(repo, { pattern: 'no such text anywhere 9f8e7d', path: 'lib' })).toBeNull();
});

test('every bug on the dashboard has a short title, a severity, a status and a location', () => {
  const d = JSON.parse(fs.readFileSync(path.join(repo, 'public/showcase/data/bug-hunter.json'), 'utf8'));
  for (const b of d.bugs) {
    expect(b.title.split(/\s+/).length, b.id).toBeLessThanOrEqual(10);
    expect(['high', 'medium', 'low']).toContain(b.severity);
    expect(['open', 'fixed']).toContain(b.status);
    expect(b.where?.line, b.id).toBeGreaterThan(0);
  }
});
