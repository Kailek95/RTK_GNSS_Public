// Vytyceni: seznam cilu, import z CSV a navigace k cili (sipka, terc s mrizkou, pipani). Pravidla jsou v jadro.js a vytyceni.js.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$, V = R.vytyceni;
  const NS = 'http://www.w3.org/2000/svg';
  let odkaz = null, kompas = null, kompasBezi = false, polohy = [], smer = null, posledniPoloha = 0, posledniPip = 0, bylVToleranci = false, seznamCas = 0;

  function svg(znacka, atributy, text) {
    const e = document.createElementNS(NS, znacka);
    Object.keys(atributy).forEach(function (k) { e.setAttribute(k, atributy[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function text(id, t) { if ($(id).textContent !== t) $(id).textContent = t; }
  function delka(v) { return v < 1 ? app.cislo(v * 100, 1) + ' cm' : app.m(v, 2); }

  // ---------- seznam cilu
  function kresliCile(ted) {
    const j = app.jadro, ul = $('cileSeznam');
    ul.textContent = '';
    seznamCas = ted;
    if (!j.cile.length) { ul.append(app.prvek('li', '', 'Zatím žádný cíl.')); return; }
    j.cilePodleVzdalenosti(ted).forEach(function (x) {
      const c = x.cil, li = document.createElement('li'), d = app.prvek('div', 'dvojice');
      li.append(app.prvek('div', 'id', c.id + ' · ' + c.nazev),
        app.prvek('div', 'radek2', (x.vzdalenost === null ? '' : delka(x.vzdalenost) + ' od roveru · ') + (c.stav === 'vytyceno' ? 'vytyčeno' + (c.bod ? ' (' + c.bod + ')' : '') : 'zbývá') +
          (c.vyska === null ? ' · bez výšky' : '') + (c.poznamka ? ' · ' + c.poznamka : '')));
      const n = app.prvek('button', 'tl', 'Navigovat'), s = app.prvek('button', 'tl tl-nebezpecne', 'Smazat');
      n.setAttribute('aria-label', 'Navigovat k cíli ' + c.id); s.setAttribute('aria-label', 'Smazat cíl ' + c.id);
      n.addEventListener('click', function () { app.naviguj({ typ: 'cil', id: c.id }); });
      s.addEventListener('click', function () { if (window.confirm('Smazat cíl ' + c.id + ' · ' + c.nazev + '?')) { j.smazCil(c.id); app.zmena(); } });
      d.append(n, s); li.append(d);
      ul.append(li);
    });
  }
  function nejblizsi(ted, krome) {
    const x = app.jadro.cilePodleVzdalenosti(ted).find(function (q) { return q.cil.stav === 'zbyva' && q.cil.id !== krome; });
    return x ? x.cil : null;
  }

  // ---------- obraz: sipka nebo terc
  function kresliSipku(uhel, kSeveru) {
    const s = svg('svg', { viewBox: '0 0 200 200' });
    s.append(svg('circle', { cx: 100, cy: 100, r: 92, fill: '#fff', stroke: '#8A968E', 'stroke-width': 2 }));
    if (kSeveru) s.append(svg('text', { x: 100, y: 26, 'text-anchor': 'middle', 'font-size': 16, 'font-weight': 700, fill: '#14201A' }, 'S'));
    s.append(svg('polygon', { points: '100,28 132,112 108,104 108,168 92,168 92,104 68,112', fill: '#1F6B45', transform: 'rotate(' + uhel.toFixed(0) + ' 100 100)' }));
    return s;
  }
  // Terc: sever nahore, cil uprostred, rover jako tecka; mrizka po 10 cm, pod 10 cm po 2 cm.
  function kresliTerc(n) {
    const blizko = n.vodorovne < 0.1, polomer = blizko ? 0.1 : 0.5, krok = blizko ? 0.02 : 0.1, k = 90 / polomer;
    const s = svg('svg', { viewBox: '0 0 200 200' });
    s.append(svg('rect', { x: 10, y: 10, width: 180, height: 180, fill: '#fff', stroke: '#8A968E', 'stroke-width': 2 }));
    for (let i = -Math.round(polomer / krok); i <= Math.round(polomer / krok); i++) {
      const p = 100 + i * krok * k, c = i === 0 ? '#8A968E' : '#D9DDD3';
      s.append(svg('line', { x1: p, y1: 10, x2: p, y2: 190, stroke: c }), svg('line', { x1: 10, y1: p, x2: 190, y2: p, stroke: c }));
    }
    s.append(svg('circle', { cx: 100, cy: 100, r: Math.max(3, n.tolerance * k), fill: 'rgba(31,107,69,.2)', stroke: '#1F6B45', 'stroke-width': 2 }));
    s.append(svg('line', { x1: 92, y1: 100, x2: 108, y2: 100, stroke: '#1F6B45', 'stroke-width': 2 }), svg('line', { x1: 100, y1: 92, x2: 100, y2: 108, stroke: '#1F6B45', 'stroke-width': 2 }));
    // rover lezi od cile opacnym smerem, nez kolik zbyva dojit
    s.append(svg('circle', { cx: 100 - n.e * k, cy: 100 + n.n * k, r: 7, fill: n.fix ? '#2563EB' : '#A16207', stroke: '#fff', 'stroke-width': 2 }));
    s.append(svg('text', { x: 100, y: 24, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: '#14201A' }, 'S'));
    s.append(svg('text', { x: 186, y: 186, 'text-anchor': 'end', 'font-size': 11, fill: '#55625A' }, 'mřížka ' + Math.round(krok * 100) + ' cm'));
    return s;
  }

  function ticho() { app.trvalyTon(false); bylVToleranci = false; }

  function kresliNavigaci(ted) {
    const j = app.jadro, n = j.navigace(odkaz, ted), nast = app.upozorneni();
    if (!n) { $('dlgVytyceni').close(); return; }
    text('vyNadpis', 'K cíli: ' + (n.cil.typ === 'vrchol' ? '' : n.cil.id + ' · ') + n.cil.nazev);
    const var_ = [];
    if (!n.data) var_.push('Rover neposílá polohu.');
    else {
      if (!n.fix) var_.push('Bez RTK fixu (' + app.kvalita(n.kvalita) + '): vzdálenost je jen hrubá a dosažení cíle se nepotvrzuje.');
      if (n.slabaPresnost) var_.push('Odhad přesnosti ± ' + app.cm(n.presnost) + ' je horší než tolerance ' + app.cm(n.tolerance) + '.');
    }
    if (n.nenavazano) var_.push('Cíl je změřený se základnou, která není navázaná na dnešní. Může ležet jinde o decimetry až metry.');
    $('vyVarovani').hidden = !var_.length;
    text('vyVarovani', var_.join(' '));
    $('vyZamerit').disabled = !j.muzeMerit(ted).ok;
    if (!n.data) { text('vyVzdalenost', '–'); text('vyRozklad', ''); text('vyVyska', ''); $('vyObraz').textContent = ''; ticho(); return; }

    $('vyVzdalenost').classList.toggle('v-toleranci', n.vToleranci);
    text('vyVzdalenost', delka(n.vodorovne));
    text('vyRozklad', n.vodorovne < 1
      ? app.cislo(Math.abs(n.n) * 100, 1) + ' cm na ' + (n.n >= 0 ? 'sever' : 'jih') + ', ' + app.cislo(Math.abs(n.e) * 100, 1) + ' cm na ' + (n.e >= 0 ? 'východ' : 'západ')
      : V.rozklad(n));
    text('vyVyska', n.u === null ? 'Cíl nemá zadanou výšku.' : 'Cíl je o ' + app.m(Math.abs(n.u), 2) + (n.u >= 0 ? ' výš' : ' níž') + ' než špička výtyčky.');

    // smer pohybu z poloh za posledni sekundy; kdyz rover stoji, drzi se posledni znamy smer
    if (ted - posledniPoloha >= 1000) {
      posledniPoloha = ted;
      const r = j.polohaRoveru(ted);
      if (r) { polohy.push(r); if (polohy.length > 4) polohy.shift(); const s = V.smerPohybu(polohy); if (s !== null) smer = s; }
    }
    const obraz = $('vyObraz');
    obraz.textContent = '';
    let stav;
    if (n.rezim === 'terc') {
      obraz.append(kresliTerc(n));
      stav = n.vToleranci ? 'V toleranci ' + app.cm(n.tolerance) + '. Můžeš bod zaměřit.' : 'Terč: sever je nahoře, modrá tečka je rover, střed je cíl.';
    } else {
      const natoceni = kompasBezi && kompas !== null ? kompas : smer;
      obraz.append(kresliSipku(natoceni === null ? n.azimut : V.uhelSipky(n.azimut, natoceni), natoceni === null));
      stav = 'Směr k cíli ' + app.smer(n.azimut) + '. ' + (kompasBezi && kompas !== null ? 'Šipka podle kompasu telefonu.' : smer !== null ? 'Šipka podle směru chůze (nahoře je směr, kterým jdeš).' : 'Šipka je orientovaná k severu (nahoře je sever). Rozejdi se, nebo zapni kompas.');
    }
    text('vyStav', stav);

    // pipani: od 2 m se zrychluje, v toleranci souvisly ton a vibrace; jen s fixem
    if (!nast.vytyceni || !n.fix || n.pipani === null) { ticho(); return; }
    if (n.vToleranci) {
      if (!bylVToleranci) { bylVToleranci = true; app.vibruj([200, 100, 200]); }
      app.trvalyTon(true, 1100);
    } else {
      ticho();
      if (ted - posledniPip >= n.pipani) { posledniPip = ted; app.zahraj([[880, 60]]); }
    }
  }

  app.naviguj = function (o) {
    if (!app.jadro.cilNavigace(o)) return false;
    odkaz = o; polohy = []; smer = null; bylVToleranci = false;
    app.odemkniZvuk();
    kresliNavigaci(Date.now());
    if (!$('dlgVytyceni').open) $('dlgVytyceni').showModal();
    return true;
  };

  function naOrientaci(e) {
    if (typeof e.webkitCompassHeading === 'number') kompas = e.webkitCompassHeading;
    else if (e.absolute && e.alpha !== null) kompas = (360 - e.alpha) % 360;
  }
  async function prepniKompas() {
    if (kompasBezi) {
      window.removeEventListener('deviceorientationabsolute', naOrientaci); window.removeEventListener('deviceorientation', naOrientaci);
      kompasBezi = false; kompas = null; $('vyKompas').textContent = 'Zapnout kompas telefonu';
      return;
    }
    if (!window.DeviceOrientationEvent) { $('vyKompas').textContent = 'Kompas tento prohlížeč neumí'; return; }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function' && await DeviceOrientationEvent.requestPermission() !== 'granted') { $('vyKompas').textContent = 'Kompas nebyl povolen'; return; }
    } catch (e) { $('vyKompas').textContent = 'Kompas nebyl povolen'; return; }
    window.addEventListener('deviceorientationabsolute', naOrientaci); window.addEventListener('deviceorientation', naOrientaci);
    kompasBezi = true; $('vyKompas').textContent = 'Vypnout kompas (šipka podle chůze)';
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    const vse = function () {
      app.volby($('vytBod'), [['', '– vyber bod –']].concat(app.polozkyBodu()));
      $('vytTolerance').value = +(j.nastaveniVytyceni().tolerance * 100).toFixed(1);
      kresliCile(Date.now());
    };
    const drive = app.priOkne.oknoNastroje;
    app.priOkne.oknoNastroje = function () { if (drive) drive(); vse(); };
    app.poZmene.push(function () { if (!$('oknoNastroje').hidden) vse(); });
    app.priKresleni.push(function (ted) {
      if ($('dlgVytyceni').open) kresliNavigaci(ted);
      // vzdalenosti v seznamu cilu se obnovuji po 3 s, pokud v nem zrovna neni fokus
      if (!$('oknoNastroje').hidden && j.cile.length && ted - seznamCas >= 3000 && !$('cileSeznam').contains(document.activeElement) && !document.querySelector('dialog[open]')) kresliCile(ted);
    });

    $('vytBodNavigovat').addEventListener('click', function () {
      if (!$('vytBod').value || !app.naviguj({ typ: 'bod', id: $('vytBod').value })) $('vytHlaska').textContent = 'Vyber bod.';
    });
    $('vytNejblizsi').addEventListener('click', function () {
      const c = nejblizsi(Date.now(), null);
      if (c) app.naviguj({ typ: 'cil', id: c.id }); else $('vytHlaska').textContent = 'Žádný cíl nezbývá.';
    });
    $('cilPridat').addEventListener('click', function () {
      const c = function (id) { const t = String($(id).value).trim().replace(',', '.'); return t === '' ? null : Number(t); };
      const v = j.pridejCil({ nazev: $('cilNazev').value, sirka: c('cilSirka'), delka: c('cilDelka'), vyska: c('cilVyska') }, 'rucne');
      $('vytHlaska').textContent = v.ok ? 'Přidán cíl ' + v.id + '.' : v.duvod;
      if (v.ok) { ['cilNazev', 'cilSirka', 'cilDelka', 'cilVyska'].forEach(function (id) { $(id).value = ''; }); app.zmena(); }
    });
    $('cilImport').addEventListener('change', async function () {
      const f = this.files[0];
      if (!f) return;
      try {
        const v = V.ctiCsv(await f.text());
        let pridano = 0;
        const chyby = v.chyby.slice();
        v.cile.forEach(function (c, i) { const r = j.pridejCil(c, 'csv'); if (r.ok) pridano++; else chyby.push({ radek: '(cíl ' + (i + 1) + ')', duvod: r.duvod }); });
        $('vytHlaska').textContent = 'Načteno cílů: ' + pridano + '.' + (chyby.length ? ' Vynechané řádky: ' + chyby.slice(0, 6).map(function (x) { return x.radek + ' – ' + x.duvod; }).join('; ') + (chyby.length > 6 ? '; a další (' + (chyby.length - 6) + ')' : '') + '.' : '');
        app.zmena();
      } catch (e) { $('vytHlaska').textContent = 'Soubor se nepodařilo načíst: ' + e.message; }
      this.value = '';
    });
    $('vytToleranceUlozit').addEventListener('click', function () {
      const v = j.nastavVytyceni({ tolerance: Number(String($('vytTolerance').value).replace(',', '.')) / 100 });
      $('vytHlaska').textContent = v.ok ? 'Tolerance uložena.' : v.duvod;
    });

    $('dlgVytyceni').addEventListener('close', ticho);
    $('vyZavrit').addEventListener('click', function () { $('dlgVytyceni').close(); });
    $('vyKompas').addEventListener('click', prepniKompas);
    $('vyZamerit').addEventListener('click', function () {
      const o = odkaz;
      $('dlgVytyceni').close();
      if (!app.zacniNovy({ cil: o })) app.naviguj(o);
    });
    $('vyDalsi').addEventListener('click', function () {
      const c = nejblizsi(Date.now(), odkaz && odkaz.typ === 'cil' ? odkaz.id : null);
      if (c) app.naviguj({ typ: 'cil', id: c.id }); else text('vyStav', 'Žádný další cíl nezbývá.');
    });
  });
})();
