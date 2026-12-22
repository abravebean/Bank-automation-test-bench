// The Learn Playwright page ships two built files. They must match their sources, so a change to the
// bank's rules can't leave the lessons running on an old copy.
import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.join(__dirname, '..', '..');

test('the lesson page\'s built files are up to date (npm run learn:build)', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-build-'));
  const command = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['learn:build'].replaceAll('public/showcase/learn/vendor', out);
  execSync(command, { cwd: root, stdio: 'pipe', env: { ...process.env, PATH: `${path.join(root, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}` } });
  for (const file of ['engine.js', 'acorn.js']) {
    expect(fs.readFileSync(path.join(out, file), 'utf8') === fs.readFileSync(path.join(root, 'public/showcase/learn/vendor', file), 'utf8'), `${file} is stale`).toBe(true);
  }
});
