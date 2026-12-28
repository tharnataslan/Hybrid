/* Service Worker — app shell em cache (stale-while-revalidate) para funcionar offline.
   Requisições ao Supabase (outra origem) nunca são cacheadas. */
const V = 'hybrid-v17';
const SHELL = ['/', '/index.html', '/css/app.css', '/config.js', '/manifest.webmanifest',
  '/js/app.js', '/js/catalog.js', '/js/importer.js', '/js/resumo.js', '/js/resumo-ui.js', '/js/util.js', '/js/db.js', '/js/draft.js', '/js/rest.js', '/js/model.js', '/js/store.js', '/js/ui.js', '/js/nav.js', '/js/charts.js', '/js/forms.js', '/js/editors.js', '/js/sync.js',
  '/js/garmin/ui.js', '/js/garmin/plan.js', '/js/garmin/workout.js', '/js/garmin/watch.js', '/js/garmin/match.js', '/js/views/dashboard.js', '/js/views/plan.js', '/js/views/runs.js', '/js/views/strength.js', '/js/views/food.js', '/js/views/profile.js', '/js/views/settings.js',
  '/data/exercicios.json', '/data/taco4.json', '/data/import-schema-v1.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/widget/')) return;
  e.respondWith(caches.open(V).then(c => c.match(r, { ignoreSearch: true }).then(hit => {
    const net = fetch(r).then(x => { if (x.ok) c.put(r, x.clone()); return x; })
      .catch(() => hit || (r.mode === 'navigate' ? c.match('/index.html') : Response.error()));
    return hit || net;
  })));
});
