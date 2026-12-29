// Po każdej zmianie aplikacji podnieś numer wersji - telefon pobierze wtedy nowe pliki.
const CACHE = 'dart-26';
const FILES = ['./', 'index.html', 'style.css', 'themes.css', 'main.js', 'engine.js', 'stats.js', 'charts.js', 'format.js', 'dartboard.js', 'bot.js', 'training.js', 'closing.js', 'progress.js', 'vision.js', 'camera.js', 'photos.js', 'manifest.webmanifest', 'icons/192.png', 'icons/512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dart-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
