// Minimal app-shell service worker for DinoWorld.
// Note: only real, fetchable URLs are precached — listing a directory like
// '/assets/' would make cache.addAll() reject and the install fail. Hashed
// build assets are served straight from the network (and the browser's HTTP
// cache); navigations fall back to the cached shell when offline.
const CACHE = 'dinoworld-v1'
const SHELL = ['/', '/index.html', '/manifest.json']

self.addEventListener('install', (e) =>
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))),
)

self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  ),
)

self.addEventListener('fetch', (e) =>
  e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request))),
)
