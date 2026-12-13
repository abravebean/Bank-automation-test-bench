// The showcase's live Bug Lab caps how many sandbox runs happen at once (public site).
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createShowcaseRouter } = require('../../lib/showcase/lab');

test('a busy lab answers 503 with Retry-After instead of starting more sandboxes', { tag: '@R38' }, async () => {
  const app = express();
  app.use('/api/showcase', createShowcaseRouter({ maxConcurrentJobs: 0, maxArenaJobs: 0 }));
  const server = await new Promise<import('http').Server>((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/showcase`;
    for (const p of ['/lab/F01', '/race']) {
      const res = await fetch(`${base}${p}`);
      expect(res.status, p).toBe(503);
      expect(res.headers.get('retry-after')).toBe('2');
    }
    // The worker-thread arena has its own cap.
    for (const p of ['/matrix', '/suite?bugs=F01', '/fuzz']) {
      const res = await fetch(`${base}${p}`);
      expect(res.status, p).toBe(503);
      expect(res.headers.get('retry-after')).toBe('5');
    }
    expect((await fetch(`${base}/matrix/last`)).status).toBe(204);
  } finally {
    server.close();
  }
});

test('without the answer key (as in the Docker image) it refuses with a clear fix, not a crash loop', { tag: '@R38' }, () => {
  expect(() => createShowcaseRouter({ manifestPath: '/nonexistent/bugs/manifest.json' })).toThrow(/SHOWCASE needs .*Mount it read-only/);
});
