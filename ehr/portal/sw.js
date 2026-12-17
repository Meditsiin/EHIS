// Patient portal service worker: keeps the page shell available offline. API calls always go to the network.
const shell = 'ehis-portal-v7';
const files = ['./', './portal.css', './manifest.json', './icon.svg', '../style.css', '../discharge.css', '../portal.js', '../portal-availability.js', '../home-measurements.js'];
self.addEventListener('install', event => event.waitUntil(caches.open(shell).then(cache => cache.addAll(files)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('ehis-portal-') && key !== shell) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.open(shell)).match(event.request)));
});
