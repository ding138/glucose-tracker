const ASSET_REVISION = '3384e50f483d21368ecf1ee0acabefbfff49c93e52517b90560710e9c2d02f05';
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
const ASSET_URLS = new Set(ASSETS.map((asset) => new URL(asset, self.registration.scope).href));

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

async function cachedAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  return fetch(request);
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
  if (ASSET_URLS.has(request.url)) event.respondWith(cachedAsset(request));
});
