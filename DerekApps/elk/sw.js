// Weak signal: the app opens from the copy saved on the phone. Each version is saved
// whole before it is used, so old and new files never mix. A new version shows on the
// next open. serve.py fills in VERSION from the files themselves.
const CACHE = 'elk-055b3d417070';
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'satellite.jpg', 'grid.bin', 'js/app.js', 'js/map.js', 'js/model-data.js', 'js/tract-data.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== CACHE && k.startsWith('elk-')).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
