/* Service Worker — shell em cache (stale-while-revalidate); API do Supabase nunca é cacheada */
const V='fit-v1',FONTS='fit-fonts',SHELL=['/','/index.html','/app.js','/sync.js','/config.js','/manifest.webmanifest','/vendor/supabase.js','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!=V&&k!=FONTS).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;
if(u.origin===location.origin){e.respondWith(caches.match(r,{ignoreSearch:true}).then(c=>{const n=fetch(r).then(x=>{if(x.ok){const y=x.clone();caches.open(V).then(k=>k.put(r,y))}return x}).catch(()=>c||(r.mode==='navigate'?caches.match('/index.html'):Response.error()));return c||n}))}
else if(/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){e.respondWith(caches.open(FONTS).then(k=>k.match(r).then(c=>c||fetch(r).then(x=>{k.put(r,x.clone());return x}))))}});
