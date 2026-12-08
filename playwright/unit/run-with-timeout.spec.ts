// The dashboard's per-test time limit (lib/run-with-timeout.js). A run that hits the limit
// must actually stop (its browser closed) before the limit is reported, so the run queue
// never frees a slot while a browser from that run is still open (R27).
import { test, expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runWithTimeout } = require('../../lib/run-with-timeout');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { launchPage } = require('../../lib/pw-browser');

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

test.describe('Dashboard test time limit', { tag: '@R27' }, () => {
  test('a run past the limit is told to stop, and the limit is reported only once it has stopped', async () => {
    const events: string[] = [];
    // Stands in for a test whose browser takes 100 ms to close after being told to stop.
    const slowRun = (signal: AbortSignal) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', async () => {
          events.push('told to stop');
          await delay(100);
          events.push('browser closed');
          reject(new Error('session deleted'));
        });
      });

    await expect(runWithTimeout(slowRun, 50)).rejects.toThrow('Test timed out after 0.05s');
    expect(events).toEqual(['told to stop', 'browser closed']);
  });

  test('a run that finishes in time returns its message and is never told to stop', async () => {
    let signal: AbortSignal | undefined;
    const message = await runWithTimeout(async (s: AbortSignal) => {
      signal = s;
      return 'Passed in time';
    }, 1000);
    expect(message).toBe('Passed in time');
    expect(signal?.aborted).toBe(false);
  });

  test('a run that ignores the stop and passes late still counts as timed out', async () => {
    const lateRun = async () => {
      await delay(100);
      return 'Passed, but late';
    };
    await expect(runWithTimeout(lateRun, 50)).rejects.toThrow('Test timed out after 0.05s');
  });

  test("a run's own failure is reported as it is", async () => {
    await expect(
      runWithTimeout(async () => {
        throw new Error('Welcome screen never appeared');
      }, 1000)
    ).rejects.toThrow('Welcome screen never appeared');
  });

  test('a real dashboard browser stuck past the limit is closed, and the run ends soon after', async () => {
    let browser: { isConnected(): boolean } | undefined;
    const started = Date.now();
    const stuck = async (signal: AbortSignal) => {
      const launched = await launchPage({ signal });
      browser = launched.browser;
      try {
        // Waits 30 s for something that never appears, like a test against a hung bank.
        await launched.page.setContent('<p>Loading…</p>');
        await launched.page.waitForSelector('#never', { timeout: 30_000 });
      } finally {
        await launched.browser.close(); // as every dashboard test does
      }
    };
    await expect(runWithTimeout(stuck, 3_000)).rejects.toThrow('Test timed out after 3s');
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(browser?.isConnected()).toBe(false);
  });
});
