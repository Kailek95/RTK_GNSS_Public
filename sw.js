// Service worker: uklada soubory aplikace, aby sla spustit bez signalu.
// Mapove dlazdice ani jine cizi adresy neuklada (podminky sluzeb to nedovoluji hromadne).
// Pri zmene souboru aplikace zvys cislo verze.
const VERZE = 'body-v15';
const SOUBORY = ['./', 'index.html', 'styl.css', 'ikona.svg', 'manifest.webmanifest',
  'knihovny/leaflet/leaflet.js', 'knihovny/leaflet/leaflet.css',
  'js/nmea.js', 'js/geo.js', 'js/kody.js', 'js/vypocty.js', 'js/delky.js', 'js/vytyceni.js', 'js/upozorneni.js', 'js/jadro.js', 'js/zakladna.js', 'js/export.js', 'js/zdroj-sim.js', 'js/zdroj-ble.js', 'js/sklad.js', 'js/projekty.js',
  'js/ui.js', 'js/ui-body.js', 'js/ui-neprimo.js', 'js/ui-zakladna.js', 'js/ui-mapa.js', 'js/ui-export.js', 'js/ui-projekty.js',
  'js/ui-kvalita.js', 'js/ui-kody.js', 'js/ui-nastroje.js', 'js/ui-trasa.js', 'js/ui-vytyceni.js'];

self.addEventListener('install', function (e) {
  // Soubory se stahuji mimo mezipamet prohlizece (reload): web dovoluje i 10 minut stare a nova verze by se z nich slozila ze starych.
  e.waitUntil(caches.open(VERZE).then(function (c) {
    return c.addAll(SOUBORY.map(function (s) { return new Request(s, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) {
    return Promise.all(k.filter(function (n) { return n !== VERZE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;   // cizi adresy nechava prohlizeci
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || fetch(e.request); }));
});
