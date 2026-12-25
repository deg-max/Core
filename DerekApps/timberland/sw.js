// Weak signal: the app opens from the copy saved on the phone. Each version is saved
// whole before it is used, so old and new files never mix. A new version shows on the
// next open. serve.py fills in VERSION from the files themselves.
const CACHE = 'timberland-9fe9078abfb0';
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'terrain.jpg', 'js/app.js', 'js/core.js', 'js/map.js', 'js/seed.js', 'js/source-sim.js', 'js/tract.js', 'js/tract-data.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== CACHE && k.startsWith('timberland-')).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.url.includes('client-error')) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
