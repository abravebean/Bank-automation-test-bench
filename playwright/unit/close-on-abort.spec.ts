// lib/close-on-abort.js: how buildDriver() and launchPage() close a browser when a dashboard
// run hits its time limit (R27).
import { test, expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { closeOnAbort } = require('../../lib/close-on-abort');

test.describe('Closing the browser when a run is stopped', { tag: '@R27' }, () => {
  test('closes the browser when the run is told to stop', async () => {
    const controller = new AbortController();
    let closes = 0;
    closeOnAbort(controller.signal, async () => void closes++);
    expect(closes).toBe(0);
    controller.abort();
    expect(closes).toBe(1);
  });

  test('closes it straight away if the run was already told to stop', () => {
    let closes = 0;
    closeOnAbort(AbortSignal.abort(), async () => void closes++);
    expect(closes).toBe(1);
  });

  test('after the run has closed its browser itself, a later stop does nothing', () => {
    const controller = new AbortController();
    let closes = 0;
    const forget = closeOnAbort(controller.signal, async () => void closes++);
    forget();
    controller.abort();
    expect(closes).toBe(0);
  });

  test('works without a signal (tests run outside the dashboard)', () => {
    expect(() => closeOnAbort(undefined, async () => {})()).not.toThrow();
  });

  test('a close that fails is not an unhandled rejection', async () => {
    const controller = new AbortController();
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      closeOnAbort(controller.signal, async () => {
        throw new Error('browser already gone');
      });
      controller.abort();
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
