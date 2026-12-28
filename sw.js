// Modo sin conexión. VERSION y FILES los escribe `npm run stamp`; no los edites a mano.
const VERSION = '7a66864e5e0d';
const FILES = [
  './',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/camera.js',
  'js/crop.js',
  'js/db.js',
  'js/engine.js',
  'js/export.js',
  'js/pdf.js',
  'js/settings.js',
  'js/ui.js',
  'js/vision.js',
  'js/worker.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
];

const CACHE = `scanner-${VERSION}`;

self.addEventListener('install', (event) => {
  // cache: 'reload' evita guardar copias antiguas de la caché HTTP
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('scanner-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = event.request.mode === 'navigate' ? './' : event.request;
    return (await cache.match(key, { ignoreSearch: true })) ?? fetch(event.request);
  })());
});
