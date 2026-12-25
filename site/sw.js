// Offline support. The deploy workflow replaces 'dev' with the commit id, so
// every deploy gets a fresh cache; in development the network always wins.
const VERSION = 'dev';
// The origin is shared with the owner's other GitHub Pages, so only touch our own caches.
const PREFIX = 'kosci-';
const CACHE = PREFIX + VERSION;
const FILES = [
  './',
  'css/style.css',
  'js/app.js',
  'js/rules.js',
  'js/store.js',
  'js/theme.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  const cached = () => cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
  if (VERSION === 'dev') return fetch(request).catch(cached);
  return (await cached()) ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(self.registration.scope)) {
    event.respondWith(respond(request));
  }
});
