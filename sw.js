const ASSET_REVISION = 'b907d9c8a2fc35ca54796eebc50b5b6d1a5349d6fe0f70663aa8f95824f83bdd';
const SCOPE_KEY = encodeURIComponent(new URL(self.registration.scope).pathname);
const CACHE_PREFIX = `glucose-tracker-${SCOPE_KEY}-`;
const CACHE_NAME = `${CACHE_PREFIX}${ASSET_REVISION}`;
const ASSETS = [
  './',
  './index.html',
  './styles/app.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './src/app.mjs',
  './src/pwa.mjs',
  './src/constants.mjs',
  './src/records.mjs',
  './src/storage.mjs',
  './src/photo.mjs',
  './src/insights.mjs',
  './src/ui.mjs',
  './src/meal-state.mjs',
  './src/backup.mjs',
  './src/data-ops.mjs'
];
const STATIC_URLS = new Set(ASSETS.map((asset) => new URL(asset, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )),
  );
});

async function updateCachedResponse(cache, request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
    }
  } catch {
    // The cached response remains available when the device is offline.
  }
}

async function cachedStaticFirst(event) {
  const { request } = event;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    event.waitUntil(updateCachedResponse(cache, request));
    return cached;
  }

  const response = await fetch(request);
  if (response.ok) {
    try {
      await cache.put(request, response.clone());
    } catch {
      // Storage quota errors must not hide a successful network response.
    }
  }
  return response;
}

async function networkNavigation(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const shell = await cache.match('./index.html') ?? await cache.match('./');
    if (shell) return shell;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkNavigation(request));
    return;
  }
  if (STATIC_URLS.has(request.url)) event.respondWith(cachedStaticFirst(event));
});
