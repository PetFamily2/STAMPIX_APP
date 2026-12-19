import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { exportPublicWelcome } from '../../scripts/lib/public-welcome-export';

test('public entry works without the application, exposes only public links, and leaves the SPA untouched', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'public-welcome-'));
  try {
    exportPublicWelcome(output, true);
    const html = readFileSync(path.join(output, 'welcome.html'), 'utf8');
    expect(html).toContain('data-public-welcome="true"');
    expect(html).toContain('href="/sign-up"');
    expect(html).toContain('href="/sign-up-email"');
    expect(html).not.toContain('href="/sign-in"');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('/pwa/welcome.js');
    expect(html).not.toMatch(
      /_expo\/static|convex|auth:|token|password|QR|localStorage|sessionStorage/
    );
    exportPublicWelcome(output, false);
    expect(
      readFileSync(path.join(output, 'welcome.html'), 'utf8')
    ).not.toContain('/pwa/welcome.js');
    const registration = readFileSync('public/pwa/welcome.js', 'utf8');
    expect(registration).not.toMatch(
      /skipWaiting|location.reload|fetch\(|setItem|removeItem|console|analytics/
    );
  } finally {
    rmSync(output, { recursive: true });
  }
});

test('first-visit privacy notice is after the entry actions and does not overlay them', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'public-welcome-'));
  try {
    exportPublicWelcome(output, true);
    const html = readFileSync(path.join(output, 'welcome.html'), 'utf8');
    const notice = html.match(/<aside[^>]+data-privacy-notice[^>]+>/)?.[0];
    expect(notice).toBeTruthy();
    expect(notice).not.toContain('position:fixed');
    expect(html.indexOf('href="/sign-up"')).toBeLessThan(html.indexOf(notice));
    expect(html.indexOf(notice)).toBeLessThan(html.indexOf('</main>'));
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('public document update consent blocks unknown or unreadable metadata and never consents for another origin', () => {
  const source = readFileSync('public/pwa/welcome.js', 'utf8');
  const run = (
    value,
    workerOrigin = 'https://preview.example',
    denied = false
  ) => {
    let handler;
    const messages = [];
    runInNewContext(source, {
      isSecureContext: true,
      location: { protocol: 'https:', origin: 'https://preview.example' },
      URL,
      sessionStorage: {
        get length() {
          if (denied) throw Error('unavailable');
          return value === undefined ? 0 : 1;
        },
        key: () => 'stampaix:web-scanner-recovery:synthetic',
        getItem: () => value,
      },
      navigator: {
        serviceWorker: {
          register: async () => ({}),
          addEventListener: (_type, callback) => {
            handler = callback;
          },
        },
      },
    });
    handler({
      data: { type: 'CHECK_UPDATE_SAFE', nonce: 'synthetic' },
      source: {
        scriptURL: workerOrigin + '/service-worker.js',
        postMessage: (message) => messages.push(message),
      },
    });
    return messages;
  };
  expect(run(undefined)[0].safe).toBe(true);
  expect(run('{"uncertain":false}')[0].safe).toBe(true);
  for (const metadata of ['{"uncertain":true}', '{}', '{'])
    expect(run(metadata)[0].safe).toBe(false);
  expect(run(undefined, 'https://preview.example', true)[0].safe).toBe(false);
  expect(run(undefined, 'https://different.example')).toEqual([]);
});
