// "Try it on your site" (lib/showcase/report.js): the URL guard rails and the grading.
import { test, expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkUrl, isPublicAddress, gradePage, overall } = require('../../lib/showcase/report');

test('only public addresses pass', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    expect(isPublicAddress(ip), ip).toBe(false);
  }
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
});

test('the URL check refuses IPs, odd ports, credentials and other schemes', () => {
  expect(checkUrl('example.com').href).toBe('https://example.com/');
  for (const bad of ['http://127.0.0.1', 'http://[::1]/', 'https://example.com:8080', 'https://u:p@example.com', 'ftp://example.com', 'localhost', 'not a url']) {
    expect(() => checkUrl(bad), bad).toThrow();
  }
});

test('grades a page from its headers and HTML', () => {
  const page = {
    url: new URL('https://example.com/'),
    ms: 120,
    bytes: 20_000,
    headers: { 'strict-transport-security': 'max-age=1', 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'content-encoding': 'br' },
    body: '<html lang="en"><head><title>Hi there</title><meta name="viewport" content="x"><meta name="description" content="d"></head><body><h1>Hi</h1><img src="a" alt="a"></body></html>',
  };
  const cats = gradePage(page);
  expect(cats.map((c: { grade: string }) => c.grade)).toEqual(['A', 'A', 'A', 'A']);
  expect(overall(cats)).toBe('A');
  const bare = gradePage({ ...page, url: new URL('http://example.com/'), headers: { 'x-powered-by': 'Express' }, body: '<img src=a>' });
  expect(bare[0].grade).toBe('F');
  expect(bare[2].findings.some((f: { text: string }) => f.text.includes('1 of 1 images'))).toBe(true);
});

test.describe('owner sites skip the token step', () => {
  const { isTrustedHost } = require('../../lib/showcase/report');
  test('the domain and its subdomains are trusted; look-alikes are not', () => {
    const d = ['kevinvtran.dev'];
    expect(isTrustedHost('kevinvtran.dev', d)).toBe(true);
    expect(isTrustedHost('applypilot.kevinvtran.dev', d)).toBe(true);
    expect(isTrustedHost('ApplyPilot.KevinVTran.dev.', d)).toBe(true);
    expect(isTrustedHost('evilkevinvtran.dev', d)).toBe(false);
    expect(isTrustedHost('kevinvtran.dev.evil.com', d)).toBe(false);
    expect(isTrustedHost('example.com', d)).toBe(false);
    expect(isTrustedHost('kevinvtran.dev', [])).toBe(false);
  });
});

test('a trusted site goes straight to the check (no token lookup, no crash)', async () => {
  const express = require('express');
  const { createReportRouter } = require('../../lib/showcase/report');
  const app = express();
  // .invalid never resolves, so the check fails at "reach the site", never at the token step.
  app.use('/r', createReportRouter({ trustedDomains: ['owner.invalid'] }));
  const srv = app.listen(0);
  try {
    const port = (srv.address() as { port: number }).port;
    const own = await (await fetch(`http://127.0.0.1:${port}/r?url=owner.invalid`)).json();
    expect(own.needsToken).toBeUndefined();
    expect(own.error).not.toContain('Cannot read');
    const other = await fetch(`http://127.0.0.1:${port}/r?url=stranger.invalid`);
    expect(other.status).toBe(403);
    expect((await other.json()).needsToken).toBe(true);
  } finally {
    srv.close();
  }
});
