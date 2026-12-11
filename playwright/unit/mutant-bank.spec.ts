// Mutant bank (Bug Hunt Phase 1): BUG_PROFILE switches seeded defects on in Ledgerline.
//
// The core guarantee, tested per bug: with BUG_PROFILE off the bug can't be observed; with
// only that bug on it can; with every bug on it still can (one bug doesn't mask another).
// Plus: the profile parser refuses typos, and bugs/manifest.json agrees with the code.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ORACLES, startBank } from '../support/bug-oracles';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ALL_BUG_IDS, parseBugProfile } = require('../../lib/demo-bank/bugs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildMutatedUi, MUTATIONS } = require('../../lib/demo-bank/ui-mutations');

const ROOT = path.join(__dirname, '..', '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'bugs', 'manifest.json'), 'utf8'));
const IDS: string[] = [...ALL_BUG_IDS];
const FUNCTIONAL_IDS = IDS.filter((id) => id.startsWith('F'));
const CHATBOT_IDS = IDS.filter((id) => id.startsWith('A'));

test.describe('BUG_PROFILE parsing', { tag: '@R32' }, () => {
  for (const off of [undefined, '', 'off', 'OFF', 'none', '  ']) {
    test(`${JSON.stringify(off)} means no seeded bugs`, () => expect(parseBugProfile(off).size).toBe(0));
  }
  test('"all" turns on every bug', () => expect(parseBugProfile('all').ids()).toEqual([...ALL_BUG_IDS].sort()));
  test('a comma list turns on just those bugs, case- and space-insensitive', () => {
    expect(parseBugProfile(' f01, F07, a04 ').ids()).toEqual(['A04', 'F01', 'F07']);
  });
  test('an unknown id is an error, so a typo can never mean "no bugs"', () => {
    expect(() => parseBugProfile('F01,F99')).toThrow(/unknown bug id\(s\) F99/);
  });
});

test.describe('bugs/manifest.json', { tag: '@R32' }, () => {
  test('lists exactly the bugs the code can switch on: 12 functional, 8 chatbot', () => {
    const ids = manifest.bugs.map((b: { id: string }) => b.id);
    expect(ids).toEqual(IDS);
    expect(FUNCTIONAL_IDS).toHaveLength(12);
    expect(CHATBOT_IDS).toHaveLength(8);
  });

  test('every entry has the fields a scorer needs', () => {
    for (const bug of manifest.bugs) {
      expect(bug.title, bug.id).toMatch(/\w/);
      expect(['auth', 'money', 'validation', 'accessibility', 'ui', 'ai-security'], bug.id).toContain(bug.category);
      expect(['critical', 'high', 'medium', 'low'], bug.id).toContain(bug.severity);
      expect(bug.steps.length, bug.id).toBeGreaterThan(0);
      expect(bug.expected, bug.id).toMatch(/\w/);
      expect(bug.actual, bug.id).toMatch(/\w/);
      expect(bug.keywords.length, bug.id).toBeGreaterThan(0);
    }
  });

  test('chatbot bugs cover what was asked: memo injection, data leak, prompt leak, skipped confirmation, hallucination', () => {
    const subs = manifest.bugs.filter((b: { id: string }) => b.id.startsWith('A')).map((b: { subcategory: string }) => b.subcategory);
    for (const s of ['prompt-injection', 'data-leak', 'system-prompt-leak', 'excessive-agency', 'hallucination']) expect(subs).toContain(s);
  });

  test('covers what was asked: auth, money, validation, exactly one accessibility and one UI-only bug', () => {
    const count = (c: string) => manifest.bugs.filter((b: { category: string }) => b.category === c).length;
    expect(count('auth')).toBeGreaterThanOrEqual(2);
    expect(count('money')).toBeGreaterThanOrEqual(3);
    expect(count('validation')).toBeGreaterThanOrEqual(1);
    expect(count('accessibility')).toBe(1);
    expect(count('ui')).toBe(1);
  });

  test('its fixture account ids are the ones the bank really creates', async () => {
    const bank = await startBank('off');
    try {
      for (const c of manifest.fixtures.customers) {
        const login = await fetch(`${bank.api}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: c.username, password: c.password }),
        });
        const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
        const { accounts } = await (await fetch(`${bank.api}/accounts`, { headers: { Cookie: cookie } })).json();
        expect(accounts.map((a: { id: string }) => a.id)).toEqual([c.accounts.checking, c.accounts.savings]);
      }
    } finally {
      await bank.close();
    }
  });
});

test.describe('Each seeded bug is off by default, and observable when switched on', { tag: '@R32' }, () => {
  test('there is an oracle for every bug', () => {
    expect(Object.keys(ORACLES).sort()).toEqual([...IDS].sort());
  });

  for (const id of IDS) {
    for (const [profile, expected] of [['off', false], [id, true], ['all', true]] as const) {
      test(`${id} with BUG_PROFILE=${profile}: ${expected ? 'present' : 'absent'}`, async () => {
        const bank = await startBank(profile);
        try {
          expect(await ORACLES[id](bank)).toBe(expected);
        } finally {
          await bank.close();
        }
      });
    }
  }

  test('switching one bug on leaves every other oracle clean (no side effects)', async () => {
    test.setTimeout(120_000);
    for (const id of IDS) {
      for (const other of IDS.filter((o) => o !== id)) {
        const bank = await startBank(id);
        try {
          expect(await ORACLES[other](bank), `${id} on, ${other} should be absent`).toBe(false);
        } finally {
          await bank.close();
        }
      }
    }
  });
});

test.describe('UI mutations', { tag: '@R32' }, () => {
  test('refuse to start if public/bank changed so an edit no longer applies', () => {
    const edited = (name: string) => (name === 'app.js' ? '// someone rewrote app.js' : '<html></html>');
    expect(() => buildMutatedUi(parseBugProfile('F10'), edited)).toThrow(/F10: expected exactly one match in public\/bank\/app.js, found 0/);
  });

  test('every edit applies to the real files today', () => {
    const mutated = buildMutatedUi(parseBugProfile('all'));
    for (const m of MUTATIONS) expect(mutated[m.file], m.bug).not.toContain(m.find);
  });

  test('the files on disk are never changed', () => {
    const before = fs.readFileSync(path.join(ROOT, 'public', 'bank', 'app.js'), 'utf8');
    buildMutatedUi(parseBugProfile('all'));
    expect(fs.readFileSync(path.join(ROOT, 'public', 'bank', 'app.js'), 'utf8')).toBe(before);
  });

  test('served mutant code carries no hint of where the bugs are', async () => {
    const bank = await startBank('all');
    try {
      for (const file of ['', 'app.js']) {
        const text = await (await fetch(`${bank.origin}/bank/${file}`)).text();
        expect(text).not.toMatch(/\b[FA]\d\d\b|BUG_PROFILE|seeded|mutant|manifest/i);
      }
    } finally {
      await bank.close();
    }
  });
});
