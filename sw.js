// Zuerst das Netz, ohne Empfang die zuletzt geladene Fassung.
const LAGER = 'freizeit-1';
const DATEIEN = ['./', 'index.html', 'style.css', 'app.js', 'staedte.json', 'daten/hannover.csv',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(LAGER).then(c => c.addAll(DATEIEN)));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys())
    if (name.startsWith('freizeit-') && name !== LAGER) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const lager = await caches.open(LAGER);
    const netz = fetch(e.request).then(async r => {
      if (r.ok) await lager.put(e.request, r.clone());
      return r;
    });
    e.waitUntil(netz.catch(() => {}));
    const altes = await lager.match(e.request);
    if (!altes) return netz;
    const warten = new Promise(ok => setTimeout(ok, 4000, altes));   // bei lahmem Netz nicht ewig warten
    return Promise.race([netz.then(r => r.ok ? r : altes).catch(() => altes), warten]);
  })());
});
