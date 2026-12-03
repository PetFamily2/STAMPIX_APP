/* Public static assets only. No API cache, offline write queue, Sync or credentials. */
const CACHE = 'stampaix-public-rc-v1';
const OFFLINE = '/pwa/offline.html';
const PUBLIC = [OFFLINE, '/pwa/icon.png', '/manifest.webmanifest'];

function offlineNavigationResponse(cached) {
  if (cached && !cached.redirected) return cached;
  if (cached?.ok && cached.url) {
    // Pages serves .html at a clean URL. A navigation cannot consume a
    // response that still carries the redirect history from cache.addAll().
    const target = new URL(cached.url);
    if (
      target.origin === self.location.origin &&
      target.pathname === '/pwa/offline' &&
      !target.search
    ) {
      const headers = new Headers(cached.headers);
      // Fetch exposes an already decoded body stream.
      headers.delete('Content-Encoding');
      headers.delete('Content-Length');
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
  }
  return new Response('Offline', { status: 503 });
}
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PUBLIC)));
  // Activation waits for closed clients or an explicit unanimous safe-update handshake.
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('stampaix-public-') && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })()
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    request.headers.has('authorization')
  )
    return;
  if (!url.search && PUBLIC.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(url.pathname);
        if (cached && request.mode === 'navigate' && url.pathname === OFFLINE)
          return offlineNavigationResponse(cached);
        return cached ?? fetch(request, { cache: 'no-store' });
      })()
    );
  } else if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(
        async () => offlineNavigationResponse(await caches.match(OFFLINE))
      )
    );
  }
  // All other requests are untouched, including Convex HTTP/WebSocket/auth/QR/analytics.
});
let audit = null;
function activationNonce(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 80
    ? value
    : crypto.randomUUID();
}
async function activateIfUnanimous(current) {
  if (!current?.ids || current.safe.size !== current.ids.size) {
    return;
  }
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  if (audit !== current) return;
  audit = null;
  if (clients.every((client) => current.safe.has(client.id))) {
    // Activation can complete only after the message event is released.
    void self.skipWaiting().catch(() => {});
  }
}
self.addEventListener('message', (event) => {
  if (event.data?.type === 'REQUEST_SAFE_ACTIVATION') {
    const nonce = activationNonce(event.data.nonce);
    audit = { nonce, ids: null, safe: new Set() };
    event.waitUntil(
      (async () => {
        const clients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        if (!audit || audit.nonce !== nonce) {
          return;
        }
        if (!clients.length) {
          audit = null;
          return;
        }
        audit.ids = new Set(clients.map((client) => client.id));
        for (const client of clients) {
          client.postMessage({ type: 'CHECK_UPDATE_SAFE', nonce });
        }
        await activateIfUnanimous(audit);
      })()
    );
  } else if (
    event.data?.type === 'UPDATE_SAFETY' &&
    audit &&
    event.data.nonce === audit.nonce &&
    event.source &&
    (!audit.ids || audit.ids.has(event.source.id))
  ) {
    if (event.data.safe !== true) {
      const blocked = audit;
      audit = null;
      if (blocked) {
        event.waitUntil(
          (async () => {
            const clients = await self.clients.matchAll({
              type: 'window',
              includeUncontrolled: true,
            });
            for (const client of clients) {
              client.postMessage({
                type: 'UPDATE_BLOCKED',
                nonce: blocked.nonce,
              });
            }
          })()
        );
      }
      return;
    }
    audit.safe.add(event.source.id);
    if (audit.ids) {
      event.waitUntil(activateIfUnanimous(audit));
    }
  }
});
function destination(value) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\')
  )
    return '/wallet';
  const url = new URL(value, self.location.origin);
  return ['/wallet', '/rewards', '/business/campaigns', '/inbox'].includes(
    url.pathname
  )
    ? url.pathname
    : '/wallet';
}
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      try {
        data = event.data?.json() ?? {};
      } catch {
        /* No raw payload reporting. */
      }
      await self.registration.showNotification('StampAix', {
        body: 'יש עדכון חדש עבורך',
        icon: '/pwa/icon.png',
        badge: '/pwa/icon.png',
        tag:
          typeof data.tag === 'string'
            ? data.tag.slice(0, 64)
            : 'stampaix-update',
        data: { href: destination(data.href) },
      });
    })()
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const href = destination(event.notification.data?.href);
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const client = clients.find(
        (c) => new URL(c.url).origin === self.location.origin
      );
      if (client) {
        await client.navigate(href);
        await client.focus();
      } else await self.clients.openWindow(href);
    })()
  );
});
