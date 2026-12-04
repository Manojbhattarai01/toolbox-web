// Offline-first service worker: app shell precached, libraries + models cached on first use.
const VERSION = 'toolbox-v1';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/lib.js', 'js/icons.js', 'js/tools.js', 'js/image-worker.js',
  ...['scanner', 'bg-remover', 'ocr', 'pdf-tools', 'compress', 'convert', 'sign', 'watermark', 'qr', 'voice'].map((t) => `js/tools/${t}.js`),
];
const RUNTIME_HOSTS = ['cdn.jsdelivr.net', 'staticimgly.com', 'tessdata.projectnaptha.com', 'unpkg.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'toolbox-libs').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // Stale-while-revalidate for the app itself: instant start, quiet updates.
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('index.html') : null);
      const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  } else if (RUNTIME_HOSTS.includes(url.hostname)) {
    // Versioned libraries and models never change: cache first.
    e.respondWith(caches.open('toolbox-libs').then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') c.put(req, r.clone());
      return r;
    }));
  }
});
