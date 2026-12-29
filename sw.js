// Offline support: try the network first, fall back to the cached copy.
const CACHE = 'paid-v16';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'sync.js', 'setup.js', 'swipe.js', 'manifest.webmanifest', 'logo.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];

// Take over straight away, and always fetch fresh copies (not the browser's 10-minute cache).
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
