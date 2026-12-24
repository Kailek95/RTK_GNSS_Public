// Kvalita mereni a upozorneni: nastaveni hranic, obrazovka Druzice s mapkou oblohy,
// vibrace a tony pri zmene stavu, drzeni rozsvicene obrazovky. Pravidla jsou v jadro.js a upozorneni.js.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$, U = R.upozorneni;
  const KLIC = 'rtk-body-upozorneni';
  const BARVY = { G: '#1F6B45', R: '#B91C1C', E: '#2563EB', C: '#B45309', J: '#7C3AED' };
  const KVALITY = { 'fix': 'RTK fix', 'float': 'float', 'dgps': 'DGPS', 'bez korekci': 'bez korekcí', 'neprimo': 'pásmem' };
  const NS = 'http://www.w3.org/2000/svg';
  const hlidac = new U.Hlidac();
  let nast = U.vychozi(), ctx = null, zamek = null, zamekCeka = false, trvaly = null, kreslenaObloha = -1;

  try { nast = U.slouc(JSON.parse(localStorage.getItem(KLIC))); } catch (e) { /* bez ulozeneho nastaveni plati vychozi */ }
  function ulozNast() { try { localStorage.setItem(KLIC, JSON.stringify(nast)); } catch (e) { /* uloziste neni dostupne */ } }

  app.upozorneni = function () { return nast; };
  app.kvalita = function (k) { return KVALITY[k] || k || ''; };
  app.textDruzic = function (s) {
    const casti = [];
    ['G', 'E', 'C', 'R', 'J'].forEach(function (k) { const x = s.systemy[k]; if (x && x.pouzitych) casti.push(R.nmea.NAZVY_SYSTEMU[k] + ' ' + x.pouzitych); });
    return 'Družice ' + s.pouzitych + (casti.length ? ' (' + casti.join(' · ') + ')' : '') + (s.pdop !== null ? ' · PDOP ' + app.cislo(s.pdop) : '');
  };

  // ---------- zvuk a vibrace
  // Zvuk smi prohlizec pustit az po klepnuti; vola se z tlacitek Pripojit rover a Spustit simulaci.
  app.odemkniZvuk = function () {
    try {
      if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); }
      if (ctx && ctx.state === 'suspended') ctx.resume();
    } catch (e) { ctx = null; }
  };
  // tony = [[kmitocet Hz (0 = pauza), delka ms]]. Vrati false, kdyz zvuk nejde prehrat.
  app.zahraj = function (tony) {
    if (!nast.zvuk || !ctx || ctx.state !== 'running') return false;
    let t = ctx.currentTime + 0.02;
    tony.forEach(function (x) {
      const d = Math.max(0.05, x[1] / 1000);
      if (x[0] > 0) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = x[0];
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(Math.max(0.0001, nast.hlasitost), t + 0.01);
        g.gain.setValueAtTime(Math.max(0.0001, nast.hlasitost), t + d - 0.015);
        g.gain.linearRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + d + 0.01);
      }
      t += d;
    });
    return true;
  };
  app.vibruj = function (vzor) {
    if (!nast.vibrace || !navigator.vibrate) return false;
    try { return navigator.vibrate(vzor); } catch (e) { return false; }
  };
  // Souvisly ton (vytyceni v toleranci); zap = false ho vypne.
  app.trvalyTon = function (zap, hz) {
    if (zap && !trvaly && nast.zvuk && ctx && ctx.state === 'running') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz || 1100; g.gain.value = Math.max(0.0001, nast.hlasitost);
      o.connect(g); g.connect(ctx.destination); o.start();
      trvaly = o;
    } else if (!zap && trvaly) { try { trvaly.stop(); } catch (e) { /* uz nehraje */ } trvaly = null; }
  };

  // ---------- rozsvicena obrazovka, dokud je pripojeny zdroj; po navratu do aplikace se zada znovu
  async function obrazovka() {
    const chci = nast.obrazovka && !!app.zdroj && document.visibilityState === 'visible';
    if (chci && !zamek && !zamekCeka && navigator.wakeLock) {
      zamekCeka = true;
      try { zamek = await navigator.wakeLock.request('screen'); zamek.addEventListener('release', function () { zamek = null; }); } catch (e) { zamek = null; }
      zamekCeka = false;
    } else if (!chci && zamek) { const z = zamek; zamek = null; try { await z.release(); } catch (e) { /* uz uvolneno */ } }
  }
  app.poZdroji = obrazovka;
  document.addEventListener('visibilitychange', obrazovka);

  // ---------- hlidani stavu (vola se s kazdym prekreslenim)
  function hlidej(ted) {
    const j = app.jadro, g = j.gga;
    const nove = hlidac.vyhodnot({ zdroj: !!app.zdroj, odpojeno: app.odpojeno, posledniData: app.posledniData,
      kvalita: g ? g.kvalita : null, stariKorekci: g ? g.stariKorekci : null, korekceChodi: j.korekceChodi(ted), zakladnaCeka: j.stavZakladny === 'ceka' }, ted)
      .filter(function (t) { return nast.udalosti[t]; });
    if (nove.length) { const d = U.UDALOSTI[nove[0]]; app.vibruj(d.vibrace); app.zahraj(d.tony); }
    const trva = hlidac.trva().filter(function (t) { return nast.udalosti[t]; });
    $('upozorneniPruh').hidden = !trva.length;
    const t = trva.map(function (x) { return U.UDALOSTI[x].nazev; }).join(' · ');
    if ($('upozorneniText').textContent !== t) $('upozorneniText').textContent = t;
  }

  // ---------- obrazovka Druzice
  function svg(znacka, atributy, text) {
    const e = document.createElementNS(NS, znacka);
    Object.keys(atributy).forEach(function (k) { e.setAttribute(k, atributy[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function kresliOblohu(druzice) {
    const s = svg('svg', { viewBox: '0 0 300 300' }), cx = 150, cy = 150, P = 125;
    [0, 30, 60].forEach(function (el) { s.append(svg('circle', { cx: cx, cy: cy, r: P * (90 - el) / 90, fill: el ? 'none' : '#fff', stroke: '#8A968E', 'stroke-width': 1 })); });
    s.append(svg('line', { x1: cx, y1: cy - P, x2: cx, y2: cy + P, stroke: '#D9DDD3' }), svg('line', { x1: cx - P, y1: cy, x2: cx + P, y2: cy, stroke: '#D9DDD3' }));
    [['S', cx, 16], ['J', cx, 296], ['V', 290, cy + 5], ['Z', 10, cy + 5]].forEach(function (x) {
      s.append(svg('text', { x: x[1], y: x[2], 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, fill: '#14201A' }, x[0]));
    });
    druzice.forEach(function (d) {
      if (d.el === null || d.az === null) return;
      const r = P * (90 - Math.max(0, d.el)) / 90, a = d.az * Math.PI / 180, b = BARVY[d.s] || '#55625A';
      const k = svg('circle', { cx: cx + r * Math.sin(a), cy: cy - r * Math.cos(a), r: 3 + Math.min(50, d.snr || 0) / 50 * 5,
        fill: d.u ? b : '#fff', stroke: b, 'stroke-width': 2 });
      k.append(svg('title', {}, (R.nmea.NAZVY_SYSTEMU[d.s] || d.s) + ' ' + d.prn + (d.u ? ', použitá' : ', nepoužitá') + (d.snr ? ', signál ' + d.snr + ' dB-Hz' : '')));
      s.append(k);
    });
    $('drObloha').textContent = '';
    $('drObloha').append(s);
  }
  function kresliDruzice(ted) {
    const j = app.jadro, s = j.druzice(ted), tab = $('drTabulka');
    $('drSouhrn').textContent = s ? app.textDruzic(s) + (s.hdop !== null ? ' · HDOP ' + app.cislo(s.hdop) : '') + (s.vdop !== null ? ' · VDOP ' + app.cislo(s.vdop) : '') + ' · viditelných ' + s.viditelnych
      : 'Rover neposílá přehled družic (starší firmware, nebo nepřicházejí data).';
    tab.textContent = '';
    if (s) {
      const hl = document.createElement('tr');
      ['Systém', 'Použité', 'Viditelné'].forEach(function (x) { const th = app.prvek('th', '', x); th.scope = 'col'; hl.append(th); });
      tab.append(hl);
      R.nmea.SYSTEMY.forEach(function (k) {
        const x = s.systemy[k];
        if (!x || (!x.pouzitych && !x.viditelnych)) return;
        const tr = document.createElement('tr'), n = app.prvek('td', '');
        const z = app.prvek('span', 'znacka-kodu', '\u00a0'); z.style.background = BARVY[k];
        n.append(z, R.nmea.NAZVY_SYSTEMU[k]);
        tr.append(n, app.prvek('td', '', String(x.pouzitych)), app.prvek('td', '', String(x.viditelnych)));
        tab.append(tr);
      });
    }
    const o = j.obloha && ted - j.obloha.cas <= 20000 ? j.obloha : null;
    if ((o ? o.cas : 0) !== kreslenaObloha) { kreslenaObloha = o ? o.cas : 0; kresliOblohu(o ? o.druzice : []); }
  }

  function kresliNastaveni() {
    const n = app.jadro.nastaveni();
    $('nastHranH').value = +(n.hranH * 100).toFixed(1); $('nastHranV').value = +(n.hranV * 100).toFixed(1);
    $('nastDoba').value = n.doba; $('nastPdop').value = n.pdopMax; $('nastBezFixu').checked = n.bezFixu; $('nastKontrola').checked = n.kontrola;
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    app.priKresleni.push(hlidej);
    app.priKresleni.push(function (ted) { if ($('dlgDruzice').open) kresliDruzice(ted); });
    $('ztlumit').addEventListener('click', function () { hlidac.ztlum(); app.kresli(); });
    $('druziceRadek').addEventListener('click', function () { kreslenaObloha = -1; kresliDruzice(Date.now()); $('dlgDruzice').showModal(); });
    $('drZavrit').addEventListener('click', function () { $('dlgDruzice').close(); });

    kresliNastaveni();
    $('nastUlozit').addEventListener('click', function () {
      const c = function (id) { return Number(String($(id).value).replace(',', '.')); };
      const v = j.nastav({ hranH: c('nastHranH') / 100, hranV: c('nastHranV') / 100, doba: c('nastDoba'), pdopMax: c('nastPdop'), bezFixu: $('nastBezFixu').checked, kontrola: $('nastKontrola').checked });
      $('nastHlaska').textContent = v.ok ? 'Uloženo.' + ($('nastBezFixu').checked ? ' Měření bez fixu je povolené; každé se potvrzuje zvlášť.' : '') : v.duvod;
      kresliNastaveni(); app.zmena(); app.kresli();
    });

    // nastaveni upozorneni se uklada hned a jen v tomto zarizeni
    const zatr = { upVibrace: 'vibrace', upZvuk: 'zvuk', upObrazovka: 'obrazovka', upVytyceni: 'vytyceni' };
    Object.keys(zatr).forEach(function (id) {
      $(id).checked = nast[zatr[id]];
      $(id).addEventListener('change', function () { nast[zatr[id]] = this.checked; ulozNast(); obrazovka(); if (!nast.zvuk) app.trvalyTon(false); });
    });
    $('upHlasitost').value = nast.hlasitost;
    $('upHlasitost').addEventListener('change', function () { nast.hlasitost = Number(this.value); ulozNast(); app.odemkniZvuk(); app.zahraj([[880, 150]]); });
    Object.keys(U.UDALOSTI).forEach(function (typ) {
      const l = app.prvek('label', 'zatrzitko'), i = document.createElement('input');
      i.type = 'checkbox'; i.checked = nast.udalosti[typ];
      i.addEventListener('change', function () { nast.udalosti[typ] = this.checked; ulozNast(); });
      l.append(i, ' ' + U.UDALOSTI[typ].nazev);
      $('upUdalosti').append(l);
    });
    $('upZkouska').addEventListener('click', function () {
      app.odemkniZvuk();
      const d = U.UDALOSTI.ztrata_fixu, v = app.vibruj(d.vibrace);
      setTimeout(function () {
        const z = app.zahraj(d.tony);
        $('upInfo').textContent = 'Zkouška (ztráta fixu): ' + (z ? 'zvuk přehrán' : nast.zvuk ? 'zvuk se nepodařilo přehrát' : 'zvuk je vypnutý') + ', ' +
          (v ? 'vibrace spuštěna.' : nast.vibrace ? 'vibraci toto zařízení nebo prohlížeč neumí.' : 'vibrace je vypnutá.');
      }, 150);
    });
    $('upInfo').textContent = 'Toto zařízení: vibrace ' + (navigator.vibrate ? 'ano' : 'ne') + ', držení obrazovky ' + (navigator.wakeLock ? 'ano' : 'ne') + '.';
  });
})();
