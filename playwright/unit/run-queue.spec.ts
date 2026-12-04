// Unit tests for the dashboard's run queue (lib/run-queue.js): at most N runs at once,
// first come first served, a bounded queue, and 429 over HTTP when the queue is full.
// The HTTP tests use their own tiny Express server with fake runs the test controls,
// so they never fill the queue of the shared test server.
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RunQueue, QueueFullError, withRunSlot } = require('../../lib/run-queue');

/** A promise the test resolves by hand, standing in for a test run. */
function gate() {
  let open!: () => void;
  const done = new Promise<void>((r) => (open = r));
  return { done, open };
}

const tick = () => new Promise((r) => setImmediate(r));

test.describe('RunQueue', { tag: '@R27' }, () => {
  test('runs at most maxConcurrent at once and hands slots over in arrival order', async () => {
    const q = new RunQueue({ maxConcurrent: 1, maxQueued: 5 });
    const order: string[] = [];
    let running = 0;
    let peak = 0;
    const job = async (name: string) => {
      const release = await q.acquire();
      running += 1;
      peak = Math.max(peak, running);
      order.push(name);
      await tick();
      running -= 1;
      release();
    };
    await Promise.all(['a', 'b', 'c', 'd'].map(job));
    expect(peak).toBe(1);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
    expect(q.snapshot()).toMatchObject({ active: 0, queued: 0 });
  });

  test('allows exactly maxConcurrent in parallel', async () => {
    const q = new RunQueue({ maxConcurrent: 3, maxQueued: 10 });
    let running = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        const release = await q.acquire();
        running += 1;
        peak = Math.max(peak, running);
        await tick();
        running -= 1;
        release();
      })
    );
    expect(peak).toBe(3);
  });

  test('refuses with QueueFullError (429) when every slot and queue place is taken', async () => {
    const q = new RunQueue({ maxConcurrent: 1, maxQueued: 2, retryAfterSeconds: 7 });
    const release = await q.acquire();
    const w1 = q.acquire();
    const w2 = q.acquire();
    expect(q.canAccept).toBe(false);
    const err = await q.acquire().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QueueFullError);
    expect(err).toMatchObject({ status: 429, retryAfterSeconds: 7 });
    release();
    (await w1)();
    (await w2)();
    expect(q.snapshot()).toMatchObject({ active: 0, queued: 0 });
  });

  test('a request that gives up while queued leaves the queue', async () => {
    const q = new RunQueue({ maxConcurrent: 1, maxQueued: 2 });
    const release = await q.acquire();
    const abort = new AbortController();
    const waiting = q.acquire(abort.signal);
    expect(q.snapshot().queued).toBe(1);
    abort.abort();
    await expect(waiting).rejects.toThrow(/Aborted/);
    expect(q.snapshot().queued).toBe(0);
    release();
    expect(q.snapshot().active).toBe(0); // the slot was not handed to the aborted request
  });

  test('releasing twice frees only one slot', async () => {
    const q = new RunQueue({ maxConcurrent: 1, maxQueued: 1 });
    const release = await q.acquire();
    release();
    release();
    expect(q.snapshot().active).toBe(0);
    const again = await q.acquire();
    expect(q.snapshot().active).toBe(1); // not -1 or 2
    again();
  });

  test('rejects invalid limits', () => {
    expect(() => new RunQueue({ maxConcurrent: 0 })).toThrow();
    expect(() => new RunQueue({ maxQueued: -1 })).toThrow();
  });
});

test.describe('withRunSlot over HTTP', { tag: '@R27' }, () => {
  let server: Server;
  let base: string;
  let queue: InstanceType<typeof RunQueue>;
  const gates: ReturnType<typeof gate>[] = [];

  test.beforeAll(async () => {
    queue = new RunQueue({ maxConcurrent: 1, maxQueued: 1, retryAfterSeconds: 5 });
    const app = express();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the project has no @types/express
    app.post('/run', async (req: unknown, res: any) => {
      await withRunSlot(queue, res, {
        start: () => res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }),
        queued: () => res.write(JSON.stringify({ type: 'log', message: 'Queued' }) + '\n'),
      }, async () => {
        // The gate is created only once the run starts, so gates[i] is the i-th run to start.
        const g = gate();
        gates.push(g);
        res.write(JSON.stringify({ type: 'started' }) + '\n');
        await g.done;
        res.write(JSON.stringify({ type: 'result' }) + '\n');
      });
      res.end();
    });
    await new Promise<void>((r) => (server = app.listen(0, '127.0.0.1', r)));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    gates.forEach((g) => g.open());
    await new Promise((r) => server.close(r));
  });

  test('second request queues, third gets 429 with Retry-After, and the queued one still runs', async () => {
    const first = fetch(`${base}/run`, { method: 'POST' });
    await expect.poll(() => queue.snapshot().active).toBe(1);
    const second = fetch(`${base}/run`, { method: 'POST' });
    await expect.poll(() => queue.snapshot().queued).toBe(1);

    const third = await fetch(`${base}/run`, { method: 'POST' });
    expect(third.status).toBe(429);
    expect(third.headers.get('retry-after')).toBe('5');
    expect(await third.json()).toMatchObject({ active: 1, queued: 1 });

    gates[0].open();
    const firstBody = await (await first).text();
    expect(firstBody).not.toContain('Queued');
    await expect.poll(() => gates.length).toBe(2); // the queued request is now running
    gates[1].open();
    const secondBody = await (await second).text();
    expect(secondBody.split('\n').filter(Boolean).map((l) => { const e = JSON.parse(l); return e.message ?? e.type; })).toEqual(['Queued', 'started', 'result']);
    expect(queue.snapshot()).toMatchObject({ active: 0, queued: 0 });
  });
});
