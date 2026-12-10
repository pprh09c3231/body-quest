const scope = self.registration.scope;
const cachePrefix = `bodyquest:${scope}:`;
const cacheName = `${cachePrefix}v1`;
const startUrl = new URL('./', scope).href;
const shell = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
].map((path) => new URL(path, scope).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) =>
      cache.addAll(shell.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  url.search = '';
  if (request.method !== 'GET' || !shell.includes(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cacheKey = request.mode === 'navigate' ? startUrl : url.href;
    return (await cache.match(cacheKey)) ?? fetch(request);
  })());
});
