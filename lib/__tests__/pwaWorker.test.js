import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function worker({
  deferActivation = false,
  cached = new Response('public offline'),
} = {}) {
  const handlers = {},
    notices = [],
    messages = [],
    navigations = [],
    cacheCalls = [];
  let clients = [
    {
      id: 'one',
      url: 'https://preview.example/wallet',
      postMessage: (m) => messages.push(m),
      navigate: async (href) => navigations.push(href),
      focus: async () => {},
    },
  ];
  let activations = 0,
    failNetwork = false;
  runInNewContext(readFileSync('public/service-worker.js', 'utf8'), {
    self: {
      location: { origin: 'https://preview.example' },
      addEventListener: (type, callback) => {
        handlers[type] = callback;
      },
      skipWaiting: async () => {
        activations++;
        if (deferActivation) await new Promise(() => {});
      },
      clients: {
        matchAll: async () => clients,
        claim: async () => {},
        openWindow: async (href) => navigations.push(href),
      },
      registration: {
        showNotification: async (title, data) =>
          notices.push({ title, ...data }),
      },
    },
    URL,
    Headers,
    Response,
    Set,
    crypto: { randomUUID: () => 'audit' },
    caches: {
      match: async (path) => {
        cacheCalls.push(path);
        return cached;
      },
      open: async () => ({ addAll: async (paths) => cacheCalls.push(paths) }),
      keys: async () => [],
      delete: async () => {},
    },
    fetch: async () => {
      if (failNetwork) throw new Error('offline');
      return new Response('network');
    },
  });
  async function emit(type, input = {}) {
    let wait;
    const event = {
      ...input,
      waitUntil: (promise) => {
        wait = promise;
      },
    };
    handlers[type](event);
    await wait;
  }
  function request(path, options = {}) {
    let response;
    handlers.fetch({
      request: {
        method: 'GET',
        mode: 'cors',
        headers: new Headers(),
        url: `https://preview.example${path}`,
        ...options,
      },
      respondWith: (value) => {
        response = value;
      },
    });
    return response;
  }
  return {
    emit,
    request,
    notices,
    messages,
    navigations,
    cacheCalls,
    activations: () => activations,
    clients: (value) => {
      clients = value;
    },
    offline: () => {
      failNetwork = true;
    },
  };
}
function redirectedOffline(url) {
  return Object.defineProperties(
    new Response('<p>Offline page</p>', {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'br',
        'Content-Length': '12',
        'Content-Security-Policy': "default-src 'none'",
      },
    }),
    { redirected: { value: true }, url: { value: url } }
  );
}

describe('public-only PWA worker', () => {
  test('does not intercept API, writes, authorization or QR parameters', async () => {
    const w = worker();
    for (const path of [
      '/api/mutation',
      '/api/query',
      '/join?qr=secret',
      '/pwa/icon.png?token=secret',
    ])
      expect(w.request(path)).toBeUndefined();
    expect(
      w.request('/manifest.webmanifest', { method: 'POST' })
    ).toBeUndefined();
    expect(
      w.request('/manifest.webmanifest', {
        headers: new Headers({ authorization: 'Bearer fake' }),
      })
    ).toBeUndefined();
    expect(
      w.request('/manifest.webmanifest', {
        url: 'https://other.example/manifest.webmanifest',
      })
    ).toBeUndefined();
    expect(w.cacheCalls).toHaveLength(0);
  });
  test('offline navigation uses generic fallback and never caches navigation', async () => {
    const w = worker();
    w.offline();
    expect(
      await (await w.request('/wallet', { mode: 'navigate' })).text()
    ).toBe('public offline');
    expect(w.cacheCalls).toEqual(['/pwa/offline.html']);
  });
  test.each(['/wallet', '/pwa/offline.html'])(
    'serves a navigation-safe copy of the cached canonical offline page at %s',
    async (path) => {
      const cached = redirectedOffline('https://preview.example/pwa/offline');
      const w = worker({ cached });
      w.offline();
      const response = await w.request(path, {
        mode: 'navigate',
        redirect: 'manual',
      });
      expect(cached.redirected).toBe(true);
      expect(response.redirected).toBe(false);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe(
        'text/html; charset=utf-8'
      );
      expect(response.headers.get('Content-Encoding')).toBeNull();
      expect(response.headers.get('Content-Length')).toBeNull();
      expect(response.headers.get('Content-Security-Policy')).toBe(
        "default-src 'none'"
      );
      expect(await response.text()).toBe('<p>Offline page</p>');
      expect(w.cacheCalls).toEqual(['/pwa/offline.html']);
    }
  );
  test.each([
    'https://other.example/pwa/offline',
    'https://preview.example/wallet',
  ])('does not serve unexpected redirected content from %s', async (url) => {
    const w = worker({ cached: redirectedOffline(url) });
    w.offline();
    const response = await w.request('/wallet', {
      mode: 'navigate',
      redirect: 'manual',
    });
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('Offline');
  });
  test('precaches only public static resources', async () => {
    const w = worker();
    await w.emit('install');
    expect(w.cacheCalls).toEqual([
      ['/pwa/offline.html', '/pwa/icon.png', '/manifest.webmanifest'],
    ]);
    expect(w.activations()).toBe(0);
  });
  test('busy or missing clients prevent activation, all safe clients allow it', async () => {
    const w = worker();
    w.clients([
      { id: 'one', postMessage: (message) => w.messages.push(message) },
      { id: 'two', postMessage: (message) => w.messages.push(message) },
    ]);
    await w.emit('message', { data: { type: 'REQUEST_SAFE_ACTIVATION' } });
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'audit', safe: true },
    });
    expect(w.activations()).toBe(0);
    await w.emit('message', {
      source: { id: 'two' },
      data: { type: 'UPDATE_SAFETY', nonce: 'audit', safe: false },
    });
    expect(w.activations()).toBe(0);
    expect(
      w.messages.some((message) => message.type === 'UPDATE_BLOCKED')
    ).toBe(true);
    await w.emit('message', { data: { type: 'REQUEST_SAFE_ACTIVATION' } });
    for (const id of ['one', 'two'])
      await w.emit('message', {
        source: { id },
        data: { type: 'UPDATE_SAFETY', nonce: 'audit', safe: true },
      });
    expect(w.activations()).toBe(1);
  });
  test('releases the message lifetime while browser activation is pending', async () => {
    const w = worker({ deferActivation: true });
    await w.emit('message', { data: { type: 'REQUEST_SAFE_ACTIVATION' } });
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'audit', safe: true },
    });
    expect(w.activations()).toBe(1);
  });
  test('a fresh request can activate after an unresponsive window closes', async () => {
    const w = worker();
    w.clients([
      { id: 'one', postMessage: (message) => w.messages.push(message) },
      { id: 'two', postMessage: (message) => w.messages.push(message) },
    ]);
    await w.emit('message', {
      data: { type: 'REQUEST_SAFE_ACTIVATION', nonce: 'first' },
    });
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'first', safe: true },
    });
    expect(w.activations()).toBe(0);
    w.clients([
      { id: 'one', postMessage: (message) => w.messages.push(message) },
    ]);
    await w.emit('message', {
      data: { type: 'REQUEST_SAFE_ACTIVATION', nonce: 'retry' },
    });
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'first', safe: true },
    });
    expect(w.activations()).toBe(0);
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'retry', safe: true },
    });
    expect(w.activations()).toBe(1);
  });
  test('new client appearing during update must consent as well', async () => {
    const w = worker();
    await w.emit('message', { data: { type: 'REQUEST_SAFE_ACTIVATION' } });
    w.clients([{ id: 'one' }, { id: 'new' }]);
    await w.emit('message', {
      source: { id: 'one' },
      data: { type: 'UPDATE_SAFETY', nonce: 'audit', safe: true },
    });
    expect(w.activations()).toBe(0);
  });
  test.each([
    'https://evil.example',
    '//evil.example',
    '/inbox?qr=secret',
    '/wallet#secret',
    '/\\evil.example',
    '/business/private',
  ])('push routing sanitizes %s and hides payload', async (href) => {
    const w = worker();
    await w.emit('push', {
      data: {
        json: () => ({ href, title: 'private customer', body: 'sensitive' }),
      },
    });
    expect(w.notices[0].body).toBe('יש עדכון חדש עבורך');
    expect(w.notices[0].title).toBe('StampAix');
    expect(w.notices[0].data.href).toBe(
      href.startsWith('/inbox?') ? '/inbox' : '/wallet'
    );
  });
  test('notification click routes and focuses same-origin client', async () => {
    const w = worker();
    await w.emit('notificationclick', {
      notification: { close: () => {}, data: { href: '/inbox' } },
    });
    expect(w.navigations).toEqual(['/inbox']);
  });
});

describe('installed PWA update checks', () => {
  const runtime = readFileSync('components/PwaRuntime.web.tsx', 'utf8');

  test('checks on open, return, reconnect and a fifteen minute interval', () => {
    expect(runtime).toContain('registration.update()');
    expect(runtime).toContain(
      "addEventListener('visibilitychange', onVisible)"
    );
    expect(runtime).toContain("addEventListener('online', onOnline)");
    expect(runtime).toContain('15 * 60 * 1000');
    expect(runtime).toContain("register('/service-worker.js'");
    expect(runtime).not.toContain('service-worker-update.js');
  });

  test('retries requested updates and distinguishes a missing response from local work', () => {
    expect(runtime).toContain('MAX_UPDATE_ATTEMPTS = 3');
    expect(runtime).toContain('retryUpdate.current()');
    expect(runtime).toContain("setHeld('local')");
    expect(runtime).toContain("setHeld('other')");
    expect(runtime).toContain("setHeld('timeout')");
    expect(runtime).toContain('reloadWhenSafe');
    expect(runtime).toContain('event.data.nonce === attempt.current');
  });

  test('shows one update action and holds it while work is in progress', () => {
    expect(runtime).toContain('גרסה חדשה זמינה');
    expect(runtime).toContain('עדכון עכשיו');
    expect(runtime).toContain('העדכון יתאפשר בסיום הפעולה');
    expect(runtime).toContain("type: 'REQUEST_SAFE_ACTIVATION'");
    expect(runtime).toContain('navigator.serviceWorker.controller');
    expect(runtime).toContain('stampaix:pwa-reload-at');
    expect(runtime.indexOf('hadController')).toBeLessThan(
      runtime.indexOf('location.reload()')
    );
  });

  test('update consent does not wake the retiring worker on app or welcome pages', () => {
    const welcome = readFileSync('public/pwa/welcome.js', 'utf8');
    expect(runtime).toContain('publishWaiting(worker)');
    expect(runtime).toContain('next?.waiting?.postMessage(payload)');
    expect(runtime).not.toMatch(/next\?\.active\?\.postMessage/);
    expect(welcome).toContain('const worker = registration?.waiting;');
    expect(welcome).not.toContain('registration?.active');
  });
});
