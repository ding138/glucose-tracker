const CACHE_NAME = 'glucose-tracker-v1';
const CACHE_PREFIX = 'glucose-tracker-';
const ASSETS = [
  './',
  './index.html',
  './styles/app.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './src/app.mjs',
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

async function updateCachedResponse(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
  } catch {
    // The cached response remains available when the device is offline.
  }
}

async function cachedFirst(event) {
  const { request } = event;
  const cached = await caches.match(request);
  if (cached) {
    event.waitUntil(updateCachedResponse(request));
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    if (request.mode === 'navigate') {
      const shell = await caches.match('./index.html') ?? await caches.match('./');
      if (shell) return shell;
    }
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(cachedFirst(event));
});
