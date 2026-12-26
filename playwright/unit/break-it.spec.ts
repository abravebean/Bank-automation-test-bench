// The break-it plugin (plugins/break-it): a tool that judges tests has to be right about them itself.
// Each run test uses a tiny throwaway project, so nothing here touches the real app code.
import { test, expect, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync, spawn, spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const root = path.join(__dirname, '..', '..');
const plugin = path.join(root, 'plugins', 'break-it');
const script = path.join(plugin, 'skills', 'break-it', 'scripts', 'break-it.mjs');
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

interface Break { id: string; kind: string; line: number }
interface Tool {
  findBreaks(code: string, file: string): Break[];
  applyBreak(code: string, b: Break): string;
  choose(breaks: Break[], max: number): Break[];
  changedLines(diff: string): Map<string, Set<number>>;
}
// A real import(): TypeScript would turn a plain one into require(), which can't load this file.
const tool = () => (new Function('url', 'return import(url)') as (url: string) => Promise<Tool>)(pathToFileURL(script).href);

const APP = `function canPay(balance, amount) {\n  return amount <= balance;\n}\nmodule.exports = { canPay };\n`;
const STRONG = `const { canPay } = require('./app.js');\nif (canPay(5, 5) !== true || canPay(5, 6) !== false) process.exit(1);\n`;
const WEAK = `const { canPay } = require('./app.js');\nif (canPay(5, 1) !== true || canPay(5, 6) !== false) process.exit(1);\n`;

/** A small project with one app file and one test file. */
function project(info: TestInfo, check: string, app = APP): string {
  const dir = info.outputPath('project');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'app.js'), app);
  writeFileSync(path.join(dir, 'check.js'), check);
  return dir;
}
function breakIt(dir: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}
const run = (dir: string, ...args: string[]) => breakIt(dir, '--test', 'node check.js', '--files', 'app.js', '--repeat', '2', ...args);
const app = (dir: string) => readFileSync(path.join(dir, 'app.js'), 'utf8');

test.describe('break-it: judging tests', () => {
  test('tests that check the edge catch every break, and the app is put back', ({}, info) => {
    const dir = project(info, STRONG);
    const { code, out } = run(dir);
    expect(out).toMatch(/Caught (\d+) of \1 breaks \(100%\)/);
    expect(code).toBe(0);
    expect(app(dir)).toBe(APP);
    expect(existsSync(path.join(dir, '.break-it'))).toBe(false);
  });

  test('a test that skips the edge is found out, and --only tries that one break again', ({}, info) => {
    const dir = project(info, WEAK);
    const first = run(dir, '--json', 'result.json');
    expect(first.code).toBe(1);
    const missed = json(path.join(dir, 'result.json')).results.filter((r: { result: string }) => r.result === 'missed');
    expect(missed.map((r: { what: string }) => r.what)).toEqual(['"<=" became "<": amount <= balance']);

    writeFileSync(path.join(dir, 'check.js'), STRONG);
    const again = breakIt(dir, '--test', 'node check.js', '--only', missed[0].id, '--repeat', '1');
    expect(again.out).toContain('Caught 1 of 1 breaks');
    expect(again.code).toBe(0);
  });

  test('tests that never load the file are reported as not run, not as misses', ({}, info) => {
    const { code, out } = run(project(info, 'process.exit(0);\n'));
    expect(out).toContain('NOT RUN  app.js');
    expect(out).not.toContain('MISSED');
    expect(code).toBe(2);
  });

  test('failing or flaky tests stop the run before anything is broken', ({}, info) => {
    const dir = project(info, 'process.exit(1);\n');
    expect(run(dir)).toMatchObject({ code: 2, out: expect.stringContaining('failed on the working app (run 1 of 2)') });
    // Passes the first time only.
    writeFileSync(path.join(dir, 'check.js'), `const fs = require('fs');\nif (fs.existsSync('ran')) process.exit(1);\nfs.writeFileSync('ran', '');\n`);
    expect(run(dir)).toMatchObject({ code: 2, out: expect.stringContaining('they are flaky') });
    expect(app(dir)).toBe(APP);
  });

  test('a break that makes the tests hang counts as caught', ({}, info) => {
    const loop = `let i = 0;\nwhile (i < 3) i = i + 1;\n`;
    const dir = project(info, `require('./app.js');\n`, loop);
    const { out } = run(dir, '--timeout', '1');
    expect(out).toMatch(/caught .*maths\n.*the tests hung/);
    expect(app(dir)).toBe(loop);
  });

  test('--changed breaks only the lines that changed', ({}, info) => {
    const dir = project(info, STRONG);
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'ignore' });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'one');
    writeFileSync(path.join(dir, 'app.js'), `${APP}const isBig = (n) => n > 9;\nmodule.exports.isBig = isBig;\n`);
    const { out } = breakIt(dir, '--changed', '--list');
    expect(out).toContain('app.js:5:');
    expect(out).not.toContain('app.js:2:');
  });
});

test.describe('break-it: the app always comes back', () => {
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    test(`after ${signal} in the middle of a break`, async ({}, info) => {
      test.skip(process.platform === 'win32', 'signals work differently on Windows');
      // Quick on the working app, slow on a broken one, so the stop lands while the file is broken.
      const dir = project(info, `const s = require('fs').readFileSync('app.js', 'utf8');\nif (s !== ${JSON.stringify(APP)}) setTimeout(() => process.exit(1), 5000);\n`);
      const child = spawn(process.execPath, [script, '--test', 'node check.js', '--files', 'app.js', '--repeat', '1'], { cwd: dir, stdio: 'ignore' });
      const gone = new Promise((done) => child.on('exit', done));
      await expect.poll(() => app(dir)).not.toBe(APP);
      if (signal === 'SIGKILL') expect(breakIt(dir, '--restore').out).toContain('Another break-it run is at work');
      child.kill(signal);
      await gone;
      // SIGKILL gives it no chance to tidy up, so the next run does.
      if (signal === 'SIGKILL') expect(breakIt(dir, '--restore').out).toContain('Put back app.js');
      expect(app(dir)).toBe(APP);
    });
  }

  test('an edit made while the file was broken is never overwritten', ({}, info) => {
    const dir = project(info, STRONG);
    mkdirSync(path.join(dir, '.break-it'));
    writeFileSync(path.join(dir, '.break-it', 'broken.json'), JSON.stringify({ file: 'app.js', pid: 2 ** 30, original: Buffer.from('old').toString('base64'), broken: 'x' }));
    const { code, out } = breakIt(dir, '--restore');
    expect(code).toBe(2);
    expect(out).toContain('was edited while it was broken');
    expect(app(dir)).toBe(APP);
    expect(readFileSync(path.join(dir, '.break-it', 'app.js.original'), 'utf8')).toBe('old');
  });
});

test.describe('break-it: choosing breaks', () => {
  test('every break it makes is still valid TypeScript and JSX, and changes the code', async () => {
    const { findBreaks, applyBreak } = await tool();
    const code = `export const Row = ({ n, on }: { n: number; on: boolean }) => {\n  if (n > 3 && on) return <b>{n + 1}</b>;\n  return on ? <i title="a < b">{n}</i> : null;\n};\n`;
    const breaks = findBreaks(code, 'row.tsx');
    expect(new Set(breaks.map((b) => b.kind))).toEqual(new Set(['boundary', 'logic', 'condition', 'maths', 'return']));
    for (const b of breaks) {
      const broken = applyBreak(code, b);
      expect(broken).not.toBe(code);
      expect(() => findBreaks(broken, 'row.tsx'), b.id).not.toThrow();
    }
  });

  test('a limit spreads the breaks over the code, the same ones every time', async () => {
    const { findBreaks, choose } = await tool();
    const code = Array.from({ length: 10 }, (_, i) => `function f${i}(a, b) { if (a < b && a !== 2) return a + b; return a - b; }`).join('\n');
    const all = findBreaks(code, 'many.js');
    const picked = choose(all, 10);
    expect(new Set(picked.map((b) => b.line)).size).toBe(10);
    expect(choose([...all].reverse(), 10).map((b) => b.id)).toEqual(picked.map((b) => b.id));
  });

  test('reads the changed lines out of a diff', async () => {
    const { changedLines } = await tool();
    const lines = changedLines('--- a/x.js\n+++ b/x.js\n@@ -1,0 +2,2 @@\n+a\n+b\n@@ -9 +11,0 @@\n-c\n--- a/gone.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-d\n');
    expect([...lines].map(([f, l]) => [f, [...l]])).toEqual([['x.js', [2, 3]]]);
  });
});

test.describe('break-it: the plugin and its page', () => {
  test('the marketplace, the plugin and the skill agree with each other', () => {
    const market = json(path.join(root, '.claude-plugin', 'marketplace.json'));
    const manifest = json(path.join(plugin, '.claude-plugin', 'plugin.json'));
    expect(market.plugins).toHaveLength(1);
    expect(path.join(root, market.plugins[0].source)).toBe(plugin);
    expect(market.plugins[0].name).toBe(manifest.name);
    const skill = readFileSync(path.join(plugin, 'skills', 'break-it', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---\nname: break-it\ndescription: .{50,1024}\n---\n/);
    // Every option the skill tells Claude to use is a real one.
    const help = breakIt(root, '--help').out;
    for (const [, option] of skill.matchAll(/`(--(?:list|max|restore|only|files|changed))\b/g)) expect(help).toContain(option);
    for (const file of [path.join(plugin, 'README.md'), path.join(root, 'public', 'showcase', 'break-it.html')]) {
      expect(readFileSync(file, 'utf8')).toContain(`/plugin install ${manifest.name}@${market.name}`);
    }
  });

  test('the page passes axe and fits a phone', async ({ page }) => {
    await page.route('http://showcase.test/**', (route) => route.fulfill({ path: path.join(root, 'public', new URL(route.request().url()).pathname) }));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('http://showcase.test/showcase/break-it.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Do your tests really work?');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  });
});
