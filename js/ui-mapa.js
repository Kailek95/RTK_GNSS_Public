// Mapa: podklady, katastr, body podle kodu, linie, plochy, trasy, cile vytyceni, zakladny, poloha roveru, nastroje Vzdalenost a Plocha.
// Knihovna Leaflet je pribalena v knihovny/leaflet.
// Podminky podkladu: zdroje musi byt na mape stale videt, zadne hromadne stahovani dlazdic.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  const PODMINKY = 'https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx';
  // Adresy dlazdic. Ortofoto: sluzba ArcGIS CUZK ve Web Mercator. Katastr: WMTS CUZK v merit. rade Google Maps
  // (KN = cerna kresba, KN_I = bila kresba pro leteckou mapu). Sablona adresy katastru je z dokumentu GetCapabilities sluzby: styl default, sada dlazdic = nazev vrstvy, urovne 0-25.
  const ORTO = 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}';
  // Zakladni topograficka mapa CUZK ve Web Mercator: mapa s nazvy obci, funguje i ze stranky otevrene ze souboru.
  const ZTM = 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ZTM_WM/MapServer/tile/{z}/{y}/{x}';
  const KATASTR = 'https://services.cuzk.cz/wmts/local-km-wmts-google/rest/WMTS/default/{vrstva}/{z}/{y}/{x}';
  let mapa = null, podklady = {}, katastr = null, vBody = null, vZakladny = null, rover = null, prvni = true, chybKatastr = 0;
  let vUtvary = null, vTrasy = null, vCile = null;
  // Nastroje Vzdalenost a Plocha: docasne mereni nad mapou, pocita ho jadro (vypocetMapy).
  const DOTYK = 22;             // bodu displeje: klepnuti takhle blizko znacky vybere zamereny bod, dal je to misto z mapy
  let nastroj = null;           // null, 'vzdalenost' nebo 'plocha'
  let mista = [], kroky = [];   // oznacena mista v poradi ({ bod } nebo { sirka, delka, presnost }) a predchozi stavy pro Zpet
  let vCara = null, vMista = null, tahne = false, pridano = 0;

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function ikonaBodu(kod, bezFixu, vybrany, pasmem) {
    return L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
      html: '<div class="znacka-bodu' + (bezFixu ? ' bez-fixu' : '') + (vybrany ? ' vybrany' : '') + (pasmem ? ' pasmem' : '') + '" style="background:' + (kod ? kod.barva : '#1F6B45') + '">' + esc(kod ? kod.zkratka : '') + '</div>' });
  }
  function filtr(kodId) { const f = $('mapaFiltr').value; return !f || (f === '-' ? !kodId : f === kodId); }

  // ---------- nastroje Vzdalenost a Plocha
  function cislo(v, mist) { return v.toLocaleString('cs-CZ', { minimumFractionDigits: mist, maximumFractionDigits: mist }); }
  // Delka a vymera s tolika cislicemi, kolik dovoli odhad chyby (null = zamerene body bez odhadu).
  function textDelky(v, presnost) {
    const x = R.jadro.zaokrouhli(v, presnost), des = R.jadro.desetin;
    return v >= 10000 ? cislo(x / 1000, des(presnost === null ? null : presnost / 1000)) + ' km' : cislo(x, des(presnost)) + ' m';
  }
  function textVymery(v, presnost) {
    const x = R.jadro.zaokrouhli(v, presnost), des = function (k) { return R.jadro.desetin(presnost === null ? null : presnost / k); };
    return v >= 1e6 ? cislo(x / 1e6, des(1e6)) + ' km²' : cislo(x, Math.min(des(1), v < 100 ? 2 : 1)) + ' m²' + (v >= 1e4 ? ' (' + cislo(x / 1e4, des(1e4)) + ' ha)' : '');
  }
  function textOdhadu(p, plocha) {
    if (p === null) return '';
    const x = R.jadro.zaokrouhli(p, p), mist = p < 0.1 ? 2 : p < 10 ? 1 : 0;
    return '± ' + (plocha ? (p >= 1e6 ? cislo(x / 1e6, 1) + ' km²' : cislo(x, mist) + ' m²') : p < 0.1 ? app.cm(p) : p >= 10000 ? cislo(x / 1000, 0) + ' km' : cislo(x, mist) + ' m') + ' · ';
  }

  function misto(ll) { return { sirka: ll.lat, delka: ll.lng, presnost: R.jadro.presnostMista(ll.lat, mapa.getZoom()) }; }
  function zapamatuj() { kroky.push(mista); if (kroky.length > 200) kroky.shift(); }
  function pridej(m) { zapamatuj(); mista = mista.concat(m); pridano = Date.now(); kresliPrvky(); }
  function odeber(i) {
    if (Date.now() - pridano < 400) return;      // druhe z dvojiteho klepnuti by prave pridany bod zase odebralo
    zapamatuj(); mista = mista.filter(function (_, k) { return k !== i; }); kresliPrvky();
  }
  // Klepnuti na zamereny bod: detail, nebo se zapnutym nastrojem pridat ci odebrat z mereni.
  function klikBod(id) {
    if (!nastroj) { app.otevriDetail(id); return; }
    const i = mista.findIndex(function (m) { return m.bod === id; });
    if (i >= 0) odeber(i); else pridej({ bod: id });
  }
  // Klepnuti do mapy: tesne vedle znacky plati jako klepnuti na zamereny bod.
  function klikMapa(e) {
    if (!nastroj) return;
    let id = null, nej = DOTYK;
    vBody.eachLayer(function (z) { const d = mapa.latLngToContainerPoint(z.getLatLng()).distanceTo(e.containerPoint); if (d <= nej) { nej = d; id = z.options.bodId; } });
    if (id) klikBod(id); else pridej(misto(e.latlng));
  }

  function nastavNastroj(typ) {
    const panel = !nastroj !== !typ;
    nastroj = typ;
    if (!typ) { mista = []; kroky = []; }
    [['mapaVzdalenost', 'vzdalenost'], ['mapaPlocha', 'plocha']].forEach(function (x) { $(x[0]).setAttribute('aria-pressed', String(typ === x[1])); });
    $('mapaMereni').hidden = $('mapaPodrobnosti').hidden = !typ;
    $('mapa').classList.toggle('meri', !!typ);              // mapa se zmensi o panel, aby zdroje podkladu pod ni zustaly videt
    if (typ) { mapa.closePopup(); mapa.doubleClickZoom.disable(); } else mapa.doubleClickZoom.enable();
    if (panel) mapa.invalidateSize({ animate: false });
    kresliPrvky();
  }

  // Znacky mist z mapy: jdou pretahnout, klepnutim se odeberou. Zamerene body maji svoje znacky.
  function kresliMista() {
    if (tahne) return;                                      // znacka, kterou uzivatel prave drzi, se nesmi vymenit
    vMista.clearLayers();
    mista.forEach(function (m, i) {
      if (m.bod) return;
      const z = L.marker([m.sirka, m.delka], { draggable: true, zIndexOffset: 1000, title: 'Místo z mapy', alt: 'Místo z mapy ' + (i + 1),
        icon: L.divIcon({ className: '', html: '<div class="znacka-mista"></div>', iconSize: [40, 40], iconAnchor: [20, 20] }) });
      const presun = function () { mista = mista.slice(); mista[i] = misto(z.getLatLng()); kresliCaru(); };
      z.on('click', function () { odeber(i); });
      z.on('dragstart', function () { zapamatuj(); tahne = true; });
      z.on('drag', presun);
      z.on('dragend', function () { tahne = false; presun(); });
      z.addTo(vMista);
    });
  }
  // Cara nebo plocha pres oznacena mista, delky useku a vysledek.
  function kresliCaru() {
    if (!mapa) return;
    vCara.clearLayers();
    if (!nastroj) return;
    const j = app.jadro, v = j.vypocetMapy(nastroj, mista), uzavrena = nastroj === 'plocha' && mista.length > 2;
    const b = mista.map(function (m) { const p = j.polohaMista(m); return L.latLng(p.sirka, p.delka); });
    if (b.length > 1) {
      const tvar = uzavrena ? L.polygon : L.polyline;
      tvar(b, { color: '#fff', weight: 7, opacity: 0.9, fill: false, interactive: false }).addTo(vCara);     // svetly okraj, aby cara byla videt i na tmavem snimku
      tvar(b, { color: v.krizi ? '#9F1D1D' : '#2563EB', weight: 3, fill: uzavrena, fillOpacity: 0.2, interactive: false }).addTo(vCara);
      v.useky.forEach(function (u, i) {
        const a = b[i], c = b[(i + 1) % b.length];
        if (mapa.latLngToLayerPoint(a).distanceTo(mapa.latLngToLayerPoint(c)) < 60) return;                  // popisek by kratky usek zakryl
        // popisek je znacka, ne bublina Leafletu: ta pri odebrani dozniva a pri pretahovani by nechavala stopu
        L.marker([(a.lat + c.lat) / 2, (a.lng + c.lng) / 2], { interactive: false, keyboard: false, zIndexOffset: -1000,
          icon: L.divIcon({ className: '', iconSize: [0, 0], html: '<div class="popisek-mereni">' + textDelky(u.delka, u.presnost) + '</div>' }) }).addTo(vCara);
      });
    }
    kresliVysledek(v);
  }
  function kresliVysledek(v) {
    const plocha = nastroj === 'plocha', vic = $('mapaPodrobnosti');
    const r = function (trida, text) { vic.append(app.prvek('div', trida, text)); };
    const bodu = app.pocet(v.bodu, 'bod', 'body', 'bodů') + (!v.zMapy ? '' : v.zMapy === v.bodu ? ' z mapy' : ', z toho ' + v.zMapy + ' z mapy');
    let hlavni, vedle;
    if (!v.bodu) { hlavni = 'Klepni do mapy'; vedle = 'nebo na značku zaměřeného bodu'; }
    else if (!v.dost) { hlavni = plocha ? 'Označ aspoň 3 body' : 'Klepni na další bod'; vedle = plocha ? 'Zatím ' + bodu : mista[0].bod ? 'Od bodu ' + mista[0].bod : 'Od místa z mapy'; }
    else if (v.krizi) { hlavni = 'Strany se kříží'; vedle = 'Výměru nejde spočítat, přesuň nebo odeber bod'; }
    else if (plocha) { hlavni = textVymery(v.vymera, v.presnost); vedle = textOdhadu(v.presnost, true) + bodu; }
    else { hlavni = textDelky(v.delka, v.presnost); vedle = textOdhadu(v.presnost, false) + bodu; }
    $('mapaVysledek').textContent = hlavni; $('mapaVysledekVedle').textContent = vedle;
    $('mapaZpet').disabled = !kroky.length; $('mapaVymazat').disabled = !v.bodu;
    $('mapaUlozit').disabled = !v.ulozit; $('mapaUlozit').textContent = plocha ? 'Uložit plochu' : 'Uložit linii';

    vic.textContent = '';
    if (v.mezi) app.kresliSmer(vic, v.mezi, R.jadro.desetin(v.presnost));
    else if (v.useky.length > 1) {
      if (plocha) r('', 'Obvod ' + textDelky(v.delka, v.chybaObvodu));
      r('', (plocha ? 'Strany: ' : 'Úseky: ') + v.useky.map(function (u) { return textDelky(u.delka, u.presnost); }).join(' · '));
    }
    if (plocha && v.vymera !== null) r('souhrn', 'Výměra je ' + (v.zMapy ? 'podle míst označených v mapě' : 'podle vlastního měření') + ', ne úřední výměra z katastru.');
    if (v.nenavazano) r('upozorneni velky-posun', 'Body jsou změřené se základnami, které spolu nejsou navázané. Výsledek může být vedle o decimetry až metry. Základny navaž na kartě Základna.');
    if (v.bezFixu) r('upozorneni', 'Aspoň jeden bod je změřený bez RTK fixu, výsledek je jen hrubý.');
    if (v.posun) r('upozorneni', 'Zaměřené body můžou být proti mapě všechny stejně posunuté, zhruba o metr: poloha základny ' + v.zakladna + ' není určená podle známého bodu. Odhad s tím počítá.');
    if (v.dost && !v.krizi && v.presnost === null) r('souhrn', 'Odhad přesnosti není k dispozici (bod změřený bez odhadu z roveru).');
    if (v.zMapy) {
      r('souhrn', 'Odhad u míst z mapy počítá s nepřesností klepnutí při daném přiblížení a s chybou leteckého snímku u země (0,3 m). Střechy a koruny stromů bývají na snímku posunuté, měř u paty zdi nebo kmene.' +
        ($('podklad').value === 'orto' && !$('vrstvaKatastr').checked ? '' : ' Když místa označuješ podle kresby katastru nebo Základní mapy, může být chyba větší.'));
      r('souhrn', 'Místa z mapy se neukládají. Uložit jde jen měření ze samých zaměřených bodů.');
    }
    r('souhrn', 'Dalším klepnutím označený bod odebereš, místo z mapy jde přetáhnout. Čím víc mapu přiblížíš, tím přesněji místo označíš.');
  }

  function kresliTrasy() {
    if (!mapa) return;
    const j = app.jadro;
    vTrasy.clearLayers();
    j.trasy.forEach(function (t) {
      if (!filtr(t.kod)) return;
      const k = t.kod ? j.kod(t.kod) : null, bezi = j.zaznam && j.zaznam.trasa === t;
      j.usekyTrasy(t).forEach(function (u) {
        if (u.length < 2) return;
        L.polyline(u.map(function (v) { return [v.sirka, v.delka]; }), { color: k ? k.barva : '#2563EB', weight: bezi ? 5 : 3, opacity: 0.9, dashArray: bezi ? null : '2 6', interactive: !nastroj })
          .bindTooltip(t.id + (t.nazev ? ' · ' + t.nazev : '') + (bezi ? ' (záznam běží)' : ''), { sticky: true, className: 'popisek-utvaru' }).addTo(vTrasy);
      });
    });
  }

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
    kresliCaru();
  }

  // Se zapnutym nastrojem jde klepnout jen na zamerene body; pres linie, trasy, cile a zakladny se klepe do mapy.
  function kresliPrvky() {
    if (!mapa) return;
    const j = app.jadro, pouzite = {}, klik = !nastroj;
    let jeBezFixu = false, jePasmem = false;
    vBody.clearLayers(); vZakladny.clearLayers(); vUtvary.clearLayers(); vCile.clearLayers();
    mista = mista.filter(function (m) { return !m.bod || j.platne(m.bod); });
    app.volby($('mapaFiltr'), [['', 'Všechny kódy']].concat(j.kody().map(function (k) { return [k.id, 'Jen: ' + k.nazev]; }), [['-', 'Jen body bez kódu']]));

    j.utvary.forEach(function (u) {
      if (!filtr(u.kod)) return;
      const body = u.body.map(function (b) { return j.polohaBodu(b); }).filter(function (x) { return x; }).map(function (x) { return [x.sirka, x.delka]; });
      if (body.length < 2) return;
      const k = u.kod ? j.kod(u.kod) : null, v = j.vypocetUtvaru(u.id), barva = k ? k.barva : '#14201A', plocha = u.typ === 'plocha';
      const styl = { color: plocha && !v.platna ? '#9F1D1D' : barva, weight: 3, dashArray: plocha && !v.platna ? '6 6' : null, fillOpacity: 0.15, interactive: klik };
      const tvar = plocha && body.length >= 3 ? L.polygon(body, styl) : L.polyline(u.uzavrena && body.length > 2 ? body.concat([body[0]]) : body, styl);
      tvar.bindTooltip(u.id + (u.nazev ? ' · ' + u.nazev : '') + ' · ' + (plocha ? (v.vymera !== null ? app.cislo(v.vymera, 1) + ' m²' : 'výměra neplatná') : app.m(v.delka)),
        { permanent: true, direction: 'center', className: 'popisek-utvaru' })
        .on('click', function () { app.otevriUtvar(u.id); }).addTo(vUtvary);
    });
    kresliTrasy();

    j.body.forEach(function (b) {
      const x = j.platne(b.id), vybrany = mista.some(function (m) { return m.bod === b.id; });
      if (!x || (!filtr(b.kod) && !vybrany)) return;
      const o = j.opravene(x), k = b.kod ? j.kod(b.kod) : null;
      if (k) pouzite[k.id] = k;
      jeBezFixu = jeBezFixu || !!x.bezFixu; jePasmem = jePasmem || !!x.neprimo;
      L.marker([o.sirka, o.delka], { icon: ikonaBodu(k, x.bezFixu, vybrany, !!x.neprimo), bodId: b.id, title: b.id + ' ' + b.popisek + (x.bezFixu ? ' (bez fixu)' : x.neprimo ? ' (pásmem)' : ''), alt: b.id + ' ' + b.popisek })
        .bindTooltip(b.id + ' ' + b.popisek, { permanent: true, direction: 'right', offset: [10, 0], className: 'popisek-bodu' })
        .on('click', function () { klikBod(b.id); }).addTo(vBody);
    });
    kresliMista(); kresliCaru();
    j.cile.forEach(function (c) {
      L.marker([c.sirka, c.delka], { icon: L.divIcon({ className: '', html: '<div class="znacka-cile' + (c.stav === 'vytyceno' ? ' vytyceno' : '') + '"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }),
        interactive: klik, title: 'Cíl ' + c.id + ' ' + c.nazev, alt: 'Cíl ' + c.id + ' ' + c.nazev })
        .bindTooltip(c.id + ' ' + c.nazev, { permanent: true, direction: 'left', offset: [-10, 0], className: 'popisek-bodu' })
        .on('click', function () { app.naviguj({ typ: 'cil', id: c.id }); }).addTo(vCile);
    });

    j.zakladny.forEach(function (z) {
      const akt = z.id === j.meta.aktualniZakladna, bodu = j.mereni.filter(function (m) { return m.zakladna === z.id; }).length;
      const t = app.prvek('div');
      t.append(app.prvek('strong', '', 'Základna ' + z.id + (akt ? ' (aktuální)' : '')), document.createElement('br'),
        z.zpusob.replace('zprumerovani', 'zprůměrovaná').replace('vysilana', 'zprůměrovaná').replace('soubor', 'ze souboru').replace('znamy_bod', 'podle známého bodu') +
        ' · potvrzena ' + app.cas(z.potvrzena) + ' · měření: ' + bodu);
      L.marker([z.sirka, z.delka], { icon: L.divIcon({ className: '', html: '<div class="znacka-zakladny' + (akt ? ' aktualni' : '') + '"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: klik, title: 'Základna ' + z.id, alt: 'Základna ' + z.id })
        .bindTooltip(z.id, { permanent: true, direction: 'top', offset: [0, -10], className: 'popisek-bodu' }).bindPopup(t).addTo(vZakladny);
    });
    const leg = $('mapaLegenda');
    leg.textContent = '';
    Object.keys(pouzite).forEach(function (id) { const s = app.prvek('span'); s.append(app.znackaKodu(pouzite[id]), pouzite[id].nazev); leg.append(s); });
    if (jeBezFixu) leg.append(app.prvek('span', '', 'oranžový okraj = bod bez fixu'));
    if (jePasmem) leg.append(app.prvek('span', '', 'hranatá značka = bod zaměřený pásmem'));
    if (j.cile.length) leg.append(app.prvek('span', '', 'fialový kosočtverec = cíl vytyčení (plný = vytyčeno)'));
    if (j.trasy.length) leg.append(app.prvek('span', '', 'tečkovaná čára = trasa'));
  }

  function hranice() {
    const j = app.jadro, b = [];
    j.body.forEach(function (x) { const m = j.platne(x.id); if (m) { const o = j.opravene(m); b.push([o.sirka, o.delka]); } });
    if ($('vrstvaZakladny').checked) j.zakladny.forEach(function (z) { b.push([z.sirka, z.delka]); });
    j.cile.forEach(function (c) { b.push([c.sirka, c.delka]); });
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
    vUtvary = L.layerGroup().addTo(mapa);
    vTrasy = L.layerGroup().addTo(mapa);
    vCara = L.layerGroup().addTo(mapa);
    vCile = L.layerGroup().addTo(mapa);
    vBody = L.layerGroup().addTo(mapa);
    vMista = L.layerGroup().addTo(mapa);
    vZakladny = L.layerGroup();
    L.control.scale({ imperial: false }).addTo(mapa);
    ['podklad', 'vrstvaKatastr', 'vrstvaZakladny'].forEach(function (id) { $(id).addEventListener('change', nastavVrstvy); });
    $('mapaRover').addEventListener('click', naRover);
    $('mapaFiltr').addEventListener('change', kresliPrvky);
    // prepnuti mezi nastroji oznacena mista necha, druhe klepnuti na stejny nastroj zavre
    $('mapaVzdalenost').addEventListener('click', function () { nastavNastroj(nastroj === 'vzdalenost' ? null : 'vzdalenost'); });
    $('mapaPlocha').addEventListener('click', function () { nastavNastroj(nastroj === 'plocha' ? null : 'plocha'); });
    $('mapaZavrit').addEventListener('click', function () { nastavNastroj(null); });
    $('mapaZpet').addEventListener('click', function () { if (kroky.length) { mista = kroky.pop(); kresliPrvky(); } });
    $('mapaVymazat').addEventListener('click', function () { zapamatuj(); mista = []; kresliPrvky(); });
    $('mapaUlozit').addEventListener('click', function () {
      const v = app.zalozUtvar(nastroj === 'plocha' ? 'plocha' : 'linie', mista.map(function (m) { return m.bod; }));
      if (v.ok) nastavNastroj(null); else $('mapaChyba').textContent = v.duvod;
    });
    mapa.on('click', klikMapa);
    mapa.on('zoomend', kresliCaru);
    $('mapaVse').addEventListener('click', naVse);
    nastavVrstvy();
    setInterval(function () {
      const g = app.jadro.gga, ok = g && g.lat !== null && app.jadro.dataCerstva(Date.now());
      if (app.jadro.zaznam && !$('oknoMapa').hidden) kresliTrasy();      // ziva cara zaznamenavane trasy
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
  app.mapaStav = function () { return mapa ? { bodu: vBody.getLayers().length, utvaru: vUtvary.getLayers().length, tras: vTrasy.getLayers().length, cilu: vCile.getLayers().length, zakladen: vZakladny.getLayers().length, nastroj: nastroj, mista: mista, stred: mapa.getCenter(), zoom: mapa.getZoom() } : null; };
})();
