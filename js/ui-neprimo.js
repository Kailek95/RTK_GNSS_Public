// Zamereni bodu pasmem: vyber pomocnych bodu, rucne zadane delky, nacrt, volba strany. Vypocet a pravidla jsou v delky.js a jadro.js.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  const KLIC = 'rtk-body-pasmo', NS = 'http://www.w3.org/2000/svg';
  let z = null;               // rozepsane zadani; cisla jsou texty tak, jak je uzivatel napsal
  let odlozene = null;        // zadani noveho bodu odlozene po dobu, kdy uzivatel upravuje delky jineho bodu
  let vypocet = null, casovac = 0, formularDrzet = false, posledni = 0, klicRoveru = '';

  function prazdne(bod, pomocne) {
    const radky = [0, 1, 2].map(function (i) { return { bod: (pomocne || [])[i] || '', pasmo: '' }; });
    return { bod: bod || null, zpusob: 'delky', radky: radky, obvod: '', prevyseni: '', sikme: false, kde: 'mezi', strana: null };
  }
  function pomocneZe(zad) { return zad.radky.map(function (r) { return r.bod; }); }

  // Rozepsane delky preziji zavreni aplikace; patri k projektu.
  function uloz() { try { localStorage.setItem(KLIC, JSON.stringify({ projekt: app.projekt.id, zadani: z, odlozene: odlozene })); } catch (e) { /* uloziste neni dostupne */ } }
  function nacti() {
    try {
      const o = JSON.parse(localStorage.getItem(KLIC));
      if (o && o.projekt === app.projekt.id && Array.isArray(o.zadani.radky)) { z = Object.assign(prazdne(), o.zadani); odlozene = o.odlozene || null; }
    } catch (e) { /* nic ulozeneho */ }
  }
  app.zapomenPasmo = function () { try { localStorage.removeItem(KLIC); } catch (e) { /* uloziste neni dostupne */ } };      // pri smazani projektu

  // Cislo z textu s carkou nebo teckou; prazdny text = null, necitelny = NaN (jadro ho odmitne).
  function cti(t) {
    t = String(t).trim().replace(/\s/g, '').replace(',', '.').replace('−', '-');
    return t === '' ? null : /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
  }
  function pis(v, mist) { return v === null || v === undefined ? '' : String(Number(v.toFixed(mist))).replace('.', ','); }
  function vstup() {
    const cm = cti(z.obvod);
    return { bod: z.bod, zpusob: z.zpusob, kde: z.kde, strana: z.strana, sikme: z.sikme, obvod: cm === null ? null : cm / 100, prevyseni: cti(z.prevyseni),
      radky: z.radky.map(function (r) { return { bod: r.bod, pasmo: cti(r.pasmo) }; }) };
  }

  // ---------- slovni popis ulozeneho zadani (detail bodu, historie, okno ulozeni)
  function kdeText(kde, a, b) { return kde === 'za_druhym' ? 'za ' + b + ' při pohledu od ' + a : kde === 'za_prvnim' ? 'za ' + a + ' při pohledu od ' + b : 'mezi ' + a + ' a ' + b; }
  app.popisNeprimo = function (n) {
    const d = n.pomocne.filter(function (p) { return p.pasmo !== null; }).map(function (p) { return p.bod + ' ' + app.m(p.pasmo, 2); }).join(', ');
    return (n.zpusob === 'primka' ? 'pásmem na přímce ' + kdeText(n.kde, n.pomocne[0].bod, n.pomocne[1].bod) + ', délka od ' : 'pásmem od ') + d;
  };

  // ---------- nacrt: sever nahore, pomocne body, mista vypoctu, rover
  function svg(znacka, atributy, text) {
    const e = document.createElementNS(NS, znacka);
    Object.keys(atributy).forEach(function (k) { e.setAttribute(k, atributy[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function nacrt(v, rover) {
    const S = 320, V = 250, BOK = 50, HORNI = 38, DOLNI = 52, vse = v.body.concat(v.reseni, rover ? [rover] : []);      // okraje pro popisky, sever a meritko
    const x0 = Math.min.apply(null, vse.map(function (p) { return p.x; })), x1 = Math.max.apply(null, vse.map(function (p) { return p.x; }));
    const y0 = Math.min.apply(null, vse.map(function (p) { return p.y; })), y1 = Math.max.apply(null, vse.map(function (p) { return p.y; }));
    const k = Math.min((S - 2 * BOK) / Math.max(x1 - x0, 1), (V - HORNI - DOLNI) / Math.max(y1 - y0, 1));
    const X = function (p) { return S / 2 + (p.x - (x0 + x1) / 2) * k; }, Y = function (p) { return (HORNI + V - DOLNI) / 2 - (p.y - (y0 + y1) / 2) * k; };
    const teziste = function (b) { return { x: b.reduce(function (c, p) { return c + p.x; }, 0) / b.length, y: b.reduce(function (c, p) { return c + p.y; }, 0) / b.length }; };
    const stredBodu = teziste(v.body), stredReseni = teziste(v.vybrane === null ? v.reseni : [v.reseni[v.vybrane]]);
    const s = svg('svg', { viewBox: '0 0 ' + S + ' ' + V });
    const napis = function (x, y, kotva, t, barva) { s.append(svg('text', { x: x, y: y, 'text-anchor': kotva, 'font-size': 14, 'font-weight': 700, fill: barva, stroke: '#fff', 'stroke-width': 4, 'paint-order': 'stroke' }, t)); };
    const smer = function (p, od) { const dx = X(p) - X(od), dy = Y(p) - Y(od), d = Math.hypot(dx, dy) || 1; return { x: dx / d, y: dy / d }; };
    const popis = function (p, t, barva, od) {      // popisek na strane odvracene od 'od', aby nelezel na carach
      const u = smer(p, od);
      napis(X(p) + u.x * 16, Y(p) + 5 + u.y * 20, u.x > 0.5 ? 'start' : u.x < -0.5 ? 'end' : 'middle', t, barva);
    };
    v.reseni.forEach(function (r, i) {
      if (v.vybrane !== null && v.vybrane !== i) return;
      v.body.forEach(function (b) {
        s.append(svg('line', { x1: X(b), y1: Y(b), x2: X(r), y2: Y(r), stroke: b.d === null ? '#D9DDD3' : v.vybrane === i ? '#1F6B45' : '#8A968E', 'stroke-width': 2, 'stroke-dasharray': b.d === null ? '3 5' : 'none' }));
      });
    });
    if (rover) {      // casto stoji u pomocneho bodu: popisek je na opacne strane, nez kde ma popisek ten bod
      const u = v.body.find(function (b) { return Math.hypot(X(b) - X(rover), Y(b) - Y(rover)) < 30; }), nahoru = u && smer(u, stredReseni).y > 0;
      s.append(svg('circle', { cx: X(rover), cy: Y(rover), r: 7, fill: '#2563EB', stroke: '#fff', 'stroke-width': 2 }));
      napis(X(rover), Y(rover) + (nahoru ? -12 : 21), 'middle', 'rover', '#1D4ED8');
    }
    v.body.forEach(function (b) { s.append(svg('rect', { x: X(b) - 6, y: Y(b) - 6, width: 12, height: 12, fill: '#14201A', stroke: '#fff', 'stroke-width': 2 })); popis(b, b.id, '#14201A', stredReseni); });
    v.reseni.forEach(function (r, i) {
      const plne = v.vybrane === i;
      s.append(svg('circle', { cx: X(r), cy: Y(r), r: 9, fill: plne ? '#1F6B45' : '#fff', stroke: plne ? '#1F6B45' : '#55625A', 'stroke-width': 3 }));
      popis(r, v.reseni.length > 1 ? 'AB'[i] : 'bod', plne ? '#1F6B45' : '#55625A', stredBodu);
    });
    s.append(svg('text', { x: 14, y: 20, 'font-size': 13, 'font-weight': 700, fill: '#55625A' }, 'S ↑'));
    // meritko: nejvetsi z obvyklych delek, ktera se vejde do ctvrtiny sirky
    const m = [50, 20, 10, 5, 2, 1].find(function (d) { return d * k <= S / 4; }) || 1;
    s.append(svg('line', { x1: 14, y1: V - 12, x2: 14 + m * k, y2: V - 12, stroke: '#55625A', 'stroke-width': 3 }), svg('text', { x: 14, y: V - 18, 'font-size': 12, fill: '#55625A' }, m + ' m'));
    return s;
  }

  // Rover v rovine vypoctu, kdyz ma polohu ve stejnem ramci jako pomocne body. Bez fixu je o metry vedle, na rozliseni strany to staci.
  function polohaRoveru(v, ted) {
    const j = app.jadro, r = j.polohaRoveru(ted);
    return r && r.ramec === j.ramec(v.zakladna).koren ? R.vypocty.rovina([r], v.stred)[0] : null;
  }
  function odRoveru(rover, r) { return rover ? Math.hypot(rover.x - r.x, rover.y - r.y) : null; }
  function vzdalenostiRoveru(v, rover) { return v.reseni.concat(v.body).map(function (x) { return rover ? Math.round(odRoveru(rover, x)) : '-'; }).join(); }

  // ---------- kresleni
  function text(id, t) { if ($(id).textContent !== t) $(id).textContent = t; }

  function kresliRadky() {
    const j = app.jadro, kam = $('neRadky'), primka = z.zpusob === 'primka';
    const nabidka = [['', '– vyber –']].concat(j.pomocneBody(z.bod).map(function (b) { return [b.id, b.id + ' · ' + b.popisek]; }));
    kam.textContent = '';
    z.radky.slice(0, primka ? 2 : 4).forEach(function (r, i) {
      const d = app.prvek('div', 'radek-delky'), v = document.createElement('select'), p = document.createElement('input');
      v.setAttribute('aria-label', (i + 1) + '. pomocný bod');
      app.volby(v, nabidka, r.bod);
      r.bod = v.value;                   // bod, ktery uz pomocny byt nemuze, z vyberu zmizi
      p.type = 'text'; p.inputMode = 'decimal'; p.autocomplete = 'off'; p.maxLength = 8; p.value = r.pasmo; p.id = 'nePasmo' + i;
      p.setAttribute('aria-label', 'Délka od ' + (i + 1) + '. pomocného bodu v metrech');
      p.placeholder = primka ? (i ? 'nebo odsud' : 'odsud') : i > 1 ? 'pro kontrolu' : '';
      v.addEventListener('change', function () { r.bod = this.value; z.strana = null; kresliKde(); prepocitej(); });
      p.addEventListener('input', function () { r.pasmo = this.value; pozdeji(); });
      d.append(v, p); kam.append(d);
    });
    $('neDalsiRadek').hidden = primka || z.radky.length > 3;
    $('nePrimka').hidden = !primka;
    kresliKde();
  }
  function kresliKde() {
    const a = z.radky[0].bod || 'první bod', b = z.radky[1].bod || 'druhý bod';
    app.volby($('neKde'), ['mezi', 'za_druhym', 'za_prvnim'].map(function (k) { return [k, 'Bod leží ' + (z.radky[0].bod && z.radky[1].bod ? kdeText(k, a, b) : k === 'mezi' ? 'mezi oběma body' : k === 'za_druhym' ? 'za druhým bodem' : 'za prvním bodem')]; }), z.kde);
  }

  function pozdeji() { clearTimeout(casovac); casovac = setTimeout(prepocitej, 350); }      // pri psani se nepocita po kazdem znaku
  function prepocitej() {
    clearTimeout(casovac);
    uloz();
    vypocet = app.jadro.vypocetNeprimo(vstup());
    kresliVysledek(Date.now());
  }

  function kresliVysledek(ted) {
    const j = app.jadro, v = vypocet, r = v.ok && v.vybrane !== null ? v.reseni[v.vybrane] : null, rover = v.ok ? polohaRoveru(v, ted) : null;
    text('neChyba', v.ok || v.neuplne ? '' : v.duvod);
    text('neNavod', v.neuplne ? v.duvod : '');
    $('neNavod').hidden = !v.neuplne;
    // strana
    const strany = $('neStrany');
    strany.textContent = '';
    strany.hidden = !(v.ok && v.reseni.length > 1);
    if (!strany.hidden) {
      strany.append(app.prvek('div', 'id', 'Délky vyhovují dvěma místům. Kde bod leží?'));
      v.reseni.forEach(function (x, i) {
        const l = app.prvek('label', 'zatrzitko'), o = document.createElement('input'), d = odRoveru(rover, x);
        o.type = 'radio'; o.name = 'neStrana'; o.value = x.strana; o.checked = v.vybrane === i;
        o.addEventListener('change', function () { z.strana = { kde: this.value, od: v.od, k: v.k }; prepocitej(); });
        l.append(o, app.prvek('span', '', 'Místo ' + 'AB'[i] + ': ' + x.strana + ', když se díváš od ' + v.od + ' k ' + v.k + (d === null ? '' : ' (od roveru ' + app.m(d, 0) + ')')));
        strany.append(l);
      });
    }
    klicRoveru = v.ok ? vzdalenostiRoveru(v, rover) : '';
    // nacrt; daleky rover by ho zmensil, kresli se jen pobliz
    const blizko = rover && v.reseni.concat(v.body).some(function (x) { return odRoveru(rover, x) < 30; }), kam = $('neNacrt');
    kam.textContent = '';
    kam.hidden = !v.ok;
    if (v.ok) {
      kam.append(nacrt(v, blizko ? rover : null));
      kam.setAttribute('aria-label', 'Náčrt, sever nahoře. Pomocné body ' + v.body.map(function (b) { return b.id; }).join(', ') + (r && r.strana ? '; bod leží ' + r.strana + ' při pohledu od ' + v.od + ' k ' + v.k : '') + '.');
    }
    // vysledek
    const p = $('nePresnost'), nast = j.nastaveni();
    p.hidden = !r;
    if (r) {
      const k = r.presnost / nast.hranH;
      p.className = 'presnost ' + (k <= 1 ? 'presnost-ok' : k <= 2 ? 'presnost-horsi' : 'presnost-spatna');
      text('nePresnost', 'Odhad chyby ± ' + app.cm(r.presnost) + (k <= 1 ? '' : k <= 2 ? ' · nad hranicí' : ' · výrazně nad hranicí'));
    }
    text('neSouhrn', !r ? '' : (v.reseni.length === 1 && r.strana ? 'Bod leží ' + r.strana + ', když se díváš od ' + v.od + ' k ' + v.k + '. ' : '') +
      (r.neshoda !== null && !r.nesedi ? 'Délky se shodují do ' + app.cm(r.neshoda) + '. ' : '') + (v.vysledek.vyskaEl === null ? 'Bod bude bez výšky.' : 'Nadmořská výška ' + app.m(v.vysledek.vyskaNm) + '.'));
    $('neNesedi').hidden = !(r && r.nesedi);
    text('neNesedi', r ? r.duvodNeshody : '');
    const rady = $('neRady');
    rady.textContent = '';
    (v.ok ? v.upozorneni.concat((r || v.reseni[0]).rady) : []).forEach(function (t) { rady.append(app.prvek('p', 'upozorneni', t)); });
    kresliTlacitka(ted);
  }

  function kresliTlacitka(ted) {
    const j = app.jadro, mm = j.muzeMerit(ted), nn = j.muzeNeprimo(), v = vypocet;
    $('neNovyPomocny').disabled = !mm.ok;
    text('neNovyDuvod', mm.ok ? 'Postav rover na volné místo a změř pomocný bod.' : mm.duvod);
    $('nePokracovat').disabled = !nn.ok || !v || !v.ok || v.vybrane === null;
    text('neDuvod', !nn.ok ? nn.duvod : v && v.ok && v.vybrane === null ? 'Vyber, na které straně bod leží.' : '');
  }

  function vypln() {
    const b = z.bod ? app.jadro.bod(z.bod) : null;
    text('neNadpis', b ? 'Znovu pásmem: ' + b.id + ' · ' + b.popisek : 'Zaměřit bod pásmem');
    $('neZpusob').value = z.zpusob; $('neObvod').value = z.obvod; $('nePrevyseni').value = z.prevyseni; $('neSikme').checked = z.sikme;
    if (z.prevyseni || z.sikme) $('neSvah').open = true;
    kresliRadky();
    prepocitej();
  }
  function otevri() {
    vypln();
    if (!$('dlgNeprimo').open) $('dlgNeprimo').showModal();
  }

  function zpetKNovemu() { z = odlozene || prazdne(null, pomocneZe(z)); odlozene = null; }

  // Bez bodu pokracuje v rozepsanem zadani noveho bodu, s bodem nabidne jeho ulozene delky k uprave (nebo to, co z nich uz rozepsal).
  app.zamerPasmem = function (bodId) {
    const j = app.jadro;
    formularDrzet = false;
    if (bodId && z.bod !== bodId) {
      if (!z.bod) odlozene = z;
      const u = j.vstupNeprimo(j.platne(bodId)), h = j.bod(bodId).hodnoty || {}, stare = pomocneZe(z).filter(function (b) { return b !== bodId; });
      z = prazdne(bodId, u ? [] : stare);
      if (u) {
        Object.assign(z, { zpusob: u.zpusob, kde: u.kde || 'mezi', strana: u.strana, sikme: u.sikme, obvod: pis(u.obvod === null ? null : u.obvod * 100, 1), prevyseni: pis(u.prevyseni, 3) });
        u.radky.forEach(function (r, i) { z.radky[i] = { bod: r.bod, pasmo: pis(r.pasmo, 3) }; });
      } else if (typeof h.obvod_kmene_cm === 'number') z.obvod = pis(h.obvod_kmene_cm, 1);
    } else if (!bodId && z.bod) zpetKNovemu();
    otevri();
  };
  // Z okna ulozeni zpet k delkam; vyplneny popisek a kod zustanou.
  app.upravDelky = function () { formularDrzet = true; otevri(); };
  // Po ulozeni zustanou vybrane pomocne body, at jde z nich hned zamerit dalsi bod.
  app.poUlozeniPasmem = function () { formularDrzet = false; zpetKNovemu(); uloz(); };

  app.zapojeni = (app.zapojeni || []).concat(function () {
    z = prazdne();
    nacti();
    $('zameritPasmem').addEventListener('click', function () { app.zamerPasmem(null); });
    $('neZpusob').addEventListener('change', function () { z.zpusob = this.value; z.strana = null; kresliRadky(); prepocitej(); });
    $('neKde').addEventListener('change', function () { z.kde = this.value; prepocitej(); });
    $('neDalsiRadek').addEventListener('click', function () { z.radky.push({ bod: '', pasmo: '' }); kresliRadky(); });
    $('neObvod').addEventListener('input', function () { z.obvod = this.value; pozdeji(); });
    $('nePrevyseni').addEventListener('input', function () { z.prevyseni = this.value; pozdeji(); });
    $('neSikme').addEventListener('change', function () { z.sikme = this.checked; prepocitej(); });
    // pomocny bod se meri beznym zpusobem; po ulozeni nebo zahozeni se otevre zpet tohle okno
    $('neNovyPomocny').addEventListener('click', function () {
      const cisla = app.jadro.body.map(function (b) { const m = /^Pomocný (\d+)$/.exec(b.popisek); return m ? Number(m[1]) : 0; }), cislo = Math.max.apply(null, cisla.concat(0)) + 1;
      formularDrzet = false;             // formular ted vyplni pomocny bod
      $('dlgNeprimo').close();
      if (!app.zacniNovy({ popisek: 'Pomocný ' + cislo })) { otevri(); return; }
      app.poMereni = function (id) {
        let i = -1;
        if (id) {
          i = z.radky.findIndex(function (r) { return !r.bod; });
          if (i < 0 && z.radky.length < 4 && z.zpusob === 'delky') i = z.radky.push({ bod: '', pasmo: '' }) - 1;
          if (i >= 0) { z.radky[i].bod = id; z.strana = null; }
        }
        otevri();
      };
    });
    $('nePokracovat').addEventListener('click', function () {
      prepocitej();
      const v = app.zacniNeprimo(vstup(), formularDrzet);
      if (!v.ok) { text('neChyba', v.duvod); return; }
      $('dlgNeprimo').close(); app.kresli();
    });
    $('neVymazat').addEventListener('click', function () { z = prazdne(z.bod); vypln(); });
    $('neZavrit').addEventListener('click', function () { $('dlgNeprimo').close(); });
    app.priKresleni.push(function (ted) {
      if (!$('dlgNeprimo').open || !vypocet) return;
      if (Math.abs(ted - posledni) < 1000) return;
      posledni = ted;
      // znovu se kresli, jen kdyz se rover pohnul, a ne pod prstem pri volbe strany
      if (vypocet.ok && vzdalenostiRoveru(vypocet, polohaRoveru(vypocet, ted)) !== klicRoveru && !$('neStrany').contains(document.activeElement)) kresliVysledek(ted);
      else kresliTlacitka(ted);
    });
  });
})();
