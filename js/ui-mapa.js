// Mapa: podklady, katastr, body, zakladny, poloha roveru. Knihovna Leaflet je pribalena v knihovny/leaflet.
// Licence podkladu viz .agent/pravidla.md: zdroje musi byt na mape stale videt, zadne hromadne stahovani dlazdic.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  const PODMINKY = 'https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx';
  // Adresy dlazdic. Ortofoto: sluzba ArcGIS CUZK ve Web Mercator. Katastr: WMTS CUZK v merit. rade Google Maps
  // (KN = cerna kresba, KN_I = bila kresba pro leteckou mapu). Sablona adresy katastru je z dokumentu GetCapabilities (tools/external): styl default, sada dlazdic = nazev vrstvy, urovne 0-25.
  const ORTO = 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}';
  // Zakladni topograficka mapa CUZK ve Web Mercator: mapa s nazvy obci, funguje i ze stranky otevrene ze souboru.
  const ZTM = 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ZTM_WM/MapServer/tile/{z}/{y}/{x}';
  const KATASTR = 'https://services.cuzk.cz/wmts/local-km-wmts-google/rest/WMTS/default/{vrstva}/{z}/{y}/{x}';
  let mapa = null, podklady = {}, katastr = null, vBody = null, vZakladny = null, rover = null, prvni = true, chybKatastr = 0;

  function zdroje() {
    const p = $('mapaZdroje'), casti = [];
    p.textContent = '';
    if ($('podklad').value === 'orto' || $('podklad').value === 'ztm') casti.push(document.createTextNode('© ČÚZK'));
    if ($('vrstvaKatastr').checked) { const a = app.prvek('a', '', 'ČÚZK – on-line'); a.href = PODMINKY; a.target = '_blank'; a.rel = 'noopener'; casti.push(a); }
    casti.forEach(function (c, i) { if (i) p.append(' · '); p.append(c); });
  }

  function nastavVrstvy() {
    const v = $('podklad').value;
    Object.keys(podklady).forEach(function (k) { if (k === v) podklady[k].addTo(mapa); else mapa.removeLayer(podklady[k]); });
    if (katastr) mapa.removeLayer(katastr);
    katastr = null; chybKatastr = 0; $('mapaChyba').textContent = '';
    if ($('vrstvaKatastr').checked) {
      katastr = L.tileLayer(KATASTR, { vrstva: v === 'orto' ? 'KN_I' : 'KN', minZoom: 17, maxZoom: 22, opacity: 0.9 });   // sluzba ma urovne 17 az 25
      katastr.on('tileerror', function () { if (++chybKatastr === 4) $('mapaChyba').textContent = 'Katastrální vrstvu se nedaří načíst (služba ČÚZK neodpovídá nebo se změnila adresa).'; });
      katastr.addTo(mapa);
    }
    if ($('vrstvaZakladny').checked) vZakladny.addTo(mapa); else mapa.removeLayer(vZakladny);
    zdroje();
  }

  function kresliPrvky() {
    if (!mapa) return;
    const j = app.jadro;
    vBody.clearLayers(); vZakladny.clearLayers();
    j.body.forEach(function (b) {
      const x = j.platne(b.id);
      if (!x) return;
      const o = j.opravene(x);
      L.circleMarker([o.sirka, o.delka], { radius: 7, color: '#fff', weight: 2, fillColor: '#1F6B45', fillOpacity: 1 })
        .bindTooltip(b.id + ' ' + b.popisek, { permanent: true, direction: 'right', offset: [8, 0], className: 'popisek-bodu' })
        .on('click', function () { app.otevriDetail(b.id); }).addTo(vBody);
    });
    j.zakladny.forEach(function (z) {
      const akt = z.id === j.meta.aktualniZakladna, bodu = j.mereni.filter(function (m) { return m.zakladna === z.id; }).length;
      const t = app.prvek('div');
      t.append(app.prvek('strong', '', 'Základna ' + z.id + (akt ? ' (aktuální)' : '')), document.createElement('br'),
        z.zpusob.replace('zprumerovani', 'zprůměrovaná').replace('vysilana', 'zprůměrovaná').replace('soubor', 'ze souboru').replace('znamy_bod', 'podle známého bodu') +
        ' · potvrzena ' + app.cas(z.potvrzena) + ' · měření: ' + bodu);
      L.marker([z.sirka, z.delka], { icon: L.divIcon({ className: '', html: '<div class="znacka-zakladny' + (akt ? ' aktualni' : '') + '"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: 'Základna ' + z.id, alt: 'Základna ' + z.id })
        .bindTooltip(z.id, { permanent: true, direction: 'top', offset: [0, -10], className: 'popisek-bodu' }).bindPopup(t).addTo(vZakladny);
    });
  }

  function hranice() {
    const j = app.jadro, b = [];
    j.body.forEach(function (x) { const m = j.platne(x.id); if (m) { const o = j.opravene(m); b.push([o.sirka, o.delka]); } });
    if ($('vrstvaZakladny').checked) j.zakladny.forEach(function (z) { b.push([z.sirka, z.delka]); });
    return b;
  }

  function naVse() {
    const b = hranice();
    if (b.length) mapa.fitBounds(L.latLngBounds(b).pad(0.3), { maxZoom: 20 });
    else naRover();
  }
  function naRover() {
    const g = app.jadro.gga;
    if (g && g.lat !== null && app.jadro.dataCerstva(Date.now())) mapa.setView([g.lat, g.lon], Math.max(mapa.getZoom(), 19));
  }

  function zaloz() {
    if (typeof L === 'undefined') { $('mapaChyba').textContent = 'Mapová knihovna se nenačetla.'; return; }
    mapa = L.map('mapa', { attributionControl: false, zoomControl: true, maxZoom: 22 }).setView([49.8, 15.5], 7);
    podklady.orto = L.tileLayer(ORTO, { maxZoom: 22, maxNativeZoom: 19 });
    podklady.ztm = L.tileLayer(ZTM, { maxZoom: 22, maxNativeZoom: 17 });   // hlubsi urovne nejsou overene, nad 17 se obraz zvetsuje
    vBody = L.layerGroup().addTo(mapa);
    vZakladny = L.layerGroup();
    L.control.scale({ imperial: false }).addTo(mapa);
    ['podklad', 'vrstvaKatastr', 'vrstvaZakladny'].forEach(function (id) { $(id).addEventListener('change', nastavVrstvy); });
    $('mapaRover').addEventListener('click', naRover);
    $('mapaVse').addEventListener('click', naVse);
    nastavVrstvy();
    setInterval(function () {
      const g = app.jadro.gga, ok = g && g.lat !== null && app.jadro.dataCerstva(Date.now());
      if (!ok) { if (rover) { mapa.removeLayer(rover); rover = null; } return; }
      if (!rover) rover = L.circleMarker([g.lat, g.lon], { radius: 9, color: '#fff', weight: 3, fillColor: '#2563EB', fillOpacity: 1, interactive: false }).addTo(mapa);
      rover.setLatLng([g.lat, g.lon]);
      rover.setStyle({ fillColor: g.kvalita === 4 ? '#2563EB' : '#A16207' });
    }, 1000);
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    app.priOkne.oknoMapa = function () {
      if (!mapa) zaloz();
      if (!mapa) return;
      mapa.invalidateSize();
      kresliPrvky();
      if (prvni) { prvni = false; if (hranice().length) naVse(); else naRover(); }
    };
    app.poZmene.push(kresliPrvky);
  });
  app.mapaStav = function () { return mapa ? { bodu: vBody.getLayers().length, zakladen: vZakladny.getLayers().length, stred: mapa.getCenter(), zoom: mapa.getZoom() } : null; };
})();
