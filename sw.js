// Service worker : permet l'installation et l'ouverture hors connexion
const V = 'aide-scolaire-v35';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'data.js', 'backend.js', 'exercises.js', 'docs.js', 'import.js', 'gen.js', 'pose.js', 'clean.js',
  'firebase-config.js', 'manifest.json', 'icon-v2-192.png', 'icon-v2-512.png', 'logo-texte.png', 'apple-touch-icon-v2.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Les appels Firebase (données, connexion) ne sont jamais mis en cache ici
  if (/googleapis\.com|firebaseio\.com|google\.com|firebaseapp\.com/.test(url.host) &&
      !url.host.includes('gstatic')) return;

  if (url.origin === location.origin) {
    // Fichiers de l'app : réseau d'abord (mises à jour rapides), cache en secours
    e.respondWith(
      fetch(req, { cache: 'no-cache' }).then((r) => {
        const copy = r.clone();
        caches.open(V).then((c) => c.put(req, copy));
        return r;
      }).catch(() => caches.match(req).then((r) => r || caches.match('index.html'))),
    );
  } else {
    // Bibliothèques Firebase (gstatic) : cache d'abord
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((r) => {
        const copy = r.clone();
        caches.open(V).then((c) => c.put(req, copy));
        return r;
      })),
    );
  }
});
