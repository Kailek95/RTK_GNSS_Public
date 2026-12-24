// Karta Nastroje: vzdalenost mezi dvema body (i od roveru), linie a plochy. Vypocty jsou v jadro.js a vypocty.js.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  let otevreny = null, posledni = 0;

  function znam(v, mist) { const t = Math.abs(v).toFixed(mist === undefined ? 2 : mist); return (v >= 0 || Number(t) === 0 ? '+' : '−') + t.replace('.', ','); }
  function radek(kam, trida, text) { const p = app.prvek('div', trida, text); kam.append(p); return p; }

  // Poloha podle hodnoty vyberu: 'rover' nebo ID bodu.
  app.polohaVyberu = function (hodnota, ted) {
    return hodnota === 'rover' ? app.jadro.polohaRoveru(ted) : hodnota ? app.jadro.polohaBodu(hodnota) : null;
  };
  // Prida radky se sikmou delkou, prevysenim a smerem (m z vypocetMezi); mist = desetinna mista vodorovnych slozek.
  app.kresliSmer = function (kam, m, mist) {
    radek(kam, '', m.prevyseni === null ? 'Převýšení a šikmá délka chybí, ' + (m.zMapy ? 'místo z mapy' : 'bod zaměřený pásmem') + ' nemá výšku.' : 'Šikmá ' + app.m(m.sikma, 3) + ' · převýšení ' + znam(m.prevyseni, 3) + ' m' + (m.sklon === null || m.vodorovne < 0.1 ? '' : ' · sklon ' + znam(m.sklon, 1) + ' %'));
    radek(kam, '', 'Směr ' + app.smer(m.azimut) + ' · na východ ' + znam(m.e, mist) + ' m, na sever ' + znam(m.n, mist) + ' m');
  };
  // Vypise vzdalenost, smer a prevyseni mezi dvema polohami do prvku.
  app.kresliMezi = function (kam, a, b) {
    const m = app.jadro.vypocetMezi(a, b);
    kam.textContent = '';
    if (!m) return;
    const hl = radek(kam, '');
    hl.append(app.prvek('strong', '', app.m(m.vodorovne, m.vodorovne < 100 ? 3 : 2)), ' vodorovně');
    app.kresliSmer(kam, m, 2);
    radek(kam, 'souhrn', m.presnost !== null ? 'Odhad přesnosti vzdálenosti ± ' + app.cm(m.presnost) + (m.presnostVyska !== null ? ', převýšení ± ' + app.cm(m.presnostVyska) : '') + ' (statistický odhad).'
      : 'Odhad přesnosti není k dispozici (bod změřený bez odhadu z roveru).');
    if (m.nenavazano) radek(kam, 'upozorneni velky-posun', 'Body jsou změřené se základnami, které spolu nejsou navázané. Vzdálenost může být vedle o decimetry až metry. Základny navaž na kartě Základna.');
    if (m.bezFixu) radek(kam, 'upozorneni', 'Aspoň jedna poloha je bez RTK fixu, výsledek je jen hrubý.');
  };

  function kresliVzdalenost(ted) {
    const od = $('vzdOd').value, k = $('vzdK').value, kam = $('vzdVysledek');
    if (!od || !k || od === k) { kam.textContent = od && od === k ? 'Vyber dva různé body.' : ''; return; }
    const a = app.polohaVyberu(od, ted), b = app.polohaVyberu(k, ted);
    if (!a || !b) { kam.textContent = 'Rover teď neposílá polohu.'; return; }
    app.kresliMezi(kam, a, b);
  }

  // ---------- linie a plochy
  function textUtvaru(v, u) {
    if (u.typ === 'plocha') {
      if (v.bodu < 3) return 'plocha · bodů ' + v.bodu + ' · na výměru jsou potřeba aspoň 3 body';
      if (v.krizi) return 'plocha · bodů ' + v.bodu + ' · strany se kříží, výměru nejde spočítat';
      return 'plocha · bodů ' + v.bodu + ' · výměra ' + app.cislo(v.vymera, v.vymera < 100 ? 2 : 1) + ' m² · obvod ' + app.m(v.delka);
    }
    return 'linie' + (u.uzavrena ? ' uzavřená' : '') + ' · bodů ' + v.bodu + ' · délka ' + app.m(v.delka);
  }
  app.nazevUtvaru = function (u) { return u.id + (u.nazev ? ' · ' + u.nazev : ''); };

  function kresliSeznam() {
    const j = app.jadro, ul = $('utvarySeznam');
    ul.textContent = '';
    if (!j.utvary.length) { ul.append(app.prvek('li', '', 'Zatím žádná linie ani plocha.')); return; }
    j.utvary.slice().reverse().forEach(function (u) {
      const li = app.prvek('li', 'klik'), h = app.prvek('div', 'id'), v = j.vypocetUtvaru(u.id);
      li.tabIndex = 0; li.setAttribute('role', 'button');
      if (u.kod) h.append(app.znackaKodu(j.kod(u.kod)));
      h.append(app.nazevUtvaru(u));
      li.append(h, app.prvek('div', 'radek2', textUtvaru(v, u) + (v.nenavazano ? ' · nenavázané základny' : '') + (v.bezFixu ? ' · bod bez fixu' : '')));
      const otevri = function () { app.otevriUtvar(u.id); };
      li.addEventListener('click', otevri);
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); otevri(); } });
      ul.append(li);
    });
  }

  function kresliUtvar() {
    const j = app.jadro, u = j.utvar(otevreny), v = j.vypocetUtvaru(otevreny), kam = $('utVysledek'), plocha = u.typ === 'plocha';
    $('utNadpis').textContent = (plocha ? 'Plocha ' : 'Linie ') + u.id;
    kam.textContent = '';
    const hl = radek(kam, '');
    if (plocha) {
      if (v.vymera !== null) hl.append(app.prvek('strong', '', app.cislo(v.vymera, v.vymera < 100 ? 2 : 1) + ' m²'), ' výměra');
      else hl.append(app.prvek('strong', '', 'Výměru nejde spočítat'));
      radek(kam, '', 'Obvod ' + app.m(v.delka) + (v.sikma === null ? '' : ' (po terénu ' + app.m(v.sikma) + ')') + ' · bodů ' + v.bodu);
      radek(kam, 'souhrn', 'Výměra je podle vlastního měření ve vodorovné rovině, ne úřední výměra z katastru.');
    } else {
      hl.append(app.prvek('strong', '', app.m(v.delka)), ' délka vodorovně');
      radek(kam, '', (v.sikma === null ? 'Délka po terénu chybí, některý bod nemá výšku' : 'Po terénu ' + app.m(v.sikma)) + ' · bodů ' + v.bodu + (u.uzavrena ? ' · včetně úseku zpět do prvního bodu' : ''));
    }
    if (v.presnost !== null) radek(kam, 'souhrn', 'Nejhorší odhad vodorovné přesnosti bodu ± ' + app.cm(v.presnost) + '.');
    const var_ = [];
    if (plocha && v.bodu < 3) var_.push('Plocha potřebuje aspoň 3 body.');
    if (v.krizi) var_.push('Strany plochy se kříží. Uprav pořadí bodů; výměra se do té doby nepočítá.');
    if (v.nenavazano) var_.push('Body jsou ze základen, které spolu nejsou navázané: tvar i rozměry mohou být vedle až o metry.');
    if (v.bezFixu) var_.push('Aspoň jeden bod je změřený bez RTK fixu.');
    $('utVarovani').hidden = !var_.length;
    $('utVarovani').textContent = var_.join(' ');
    $('utUzavrenaRadek').hidden = plocha;
    $('utUzavrena').checked = !!u.uzavrena;
    const ul = $('utBody');
    ul.textContent = '';
    u.body.forEach(function (id, i) {
      const b = j.bod(id), li = document.createElement('li'), d = app.prvek('div', 'dvojice');
      li.append(app.prvek('div', 'id', (i + 1) + '. ' + id + (b ? ' · ' + b.popisek : ' · (bod neexistuje)')));
      const tl = function (text, popis, vypnuto, akce) {
        const t = app.prvek('button', 'tl', text);
        t.type = 'button'; t.setAttribute('aria-label', popis + ' ' + id); t.disabled = vypnuto;
        t.addEventListener('click', akce); d.append(t);
      };
      const zmen = function (nove) { const r = j.upravUtvar(otevreny, { body: nove }); $('utChyba').textContent = r.ok ? '' : r.duvod; kresliUtvar(); app.zmena(); };
      tl('↑', 'Posunout nahoru', i === 0, function () { const n = u.body.slice(); n.splice(i - 1, 0, n.splice(i, 1)[0]); zmen(n); });
      tl('↓', 'Posunout dolů', i === u.body.length - 1, function () { const n = u.body.slice(); n.splice(i + 1, 0, n.splice(i, 1)[0]); zmen(n); });
      tl('Odebrat', 'Odebrat z útvaru', u.body.length < 2, function () { const n = u.body.slice(); n.splice(i, 1); zmen(n); });
      li.append(d);
      ul.append(li);
    });
    app.volby($('utPridat'), [['', '– vyber bod –']].concat(app.polozkyBodu()), '');
  }

  app.otevriUtvar = function (id) {
    const u = app.jadro.utvar(id);
    if (!u) return;
    otevreny = id;
    $('utNazev').value = u.nazev || ''; $('utChyba').textContent = '';
    app.volby($('utKod'), app.polozkyKodu(['', '– bez kódu –']), u.kod || '');
    kresliUtvar();
    if (!$('dlgUtvar').open) $('dlgUtvar').showModal();
  };

  // Zalozi linii nebo plochu z vybranych bodu a otevre ji. Vrati { ok, duvod }.
  app.zalozUtvar = function (typ, body) {
    if (typ === 'plocha' && body.length < 3) return { ok: false, duvod: 'Plocha potřebuje aspoň 3 body.' };
    if (typ === 'linie' && body.length < 2) return { ok: false, duvod: 'Linie potřebuje aspoň 2 body.' };
    const v = app.jadro.zalozUtvar(typ, body, '', null);
    if (v.ok) { app.zmena(); app.otevriUtvar(v.id); }
    return v;
  };

  function kresliVybery() {
    const body = app.polozkyBodu();
    app.volby($('vzdOd'), [['', '– vyber –'], ['rover', 'Rover (aktuální poloha)']].concat(body));
    app.volby($('vzdK'), [['', '– vyber –'], ['rover', 'Rover (aktuální poloha)']].concat(body));
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    const vse = function () { kresliVybery(); kresliSeznam(); kresliVzdalenost(Date.now()); };
    app.poZmene.push(function () { if (!$('oknoNastroje').hidden) vse(); });
    const drive = app.priOkne.oknoNastroje;
    app.priOkne.oknoNastroje = function () { if (drive) drive(); vse(); };
    $('vzdOd').addEventListener('change', function () { kresliVzdalenost(Date.now()); });
    $('vzdK').addEventListener('change', function () { kresliVzdalenost(Date.now()); });
    // vzdalenost od roveru se obnovuje jednou za sekundu
    app.priKresleni.push(function (ted) {
      if ($('oknoNastroje').hidden || ted - posledni < 1000) return;
      if ($('vzdOd').value !== 'rover' && $('vzdK').value !== 'rover') return;
      posledni = ted; kresliVzdalenost(ted);
    });

    $('utZavrit').addEventListener('click', function () { $('dlgUtvar').close(); });
    $('utPridat').addEventListener('change', function () {
      if (!this.value) return;
      const r = j.pridejDoUtvaru(otevreny, this.value);
      $('utChyba').textContent = r.ok ? '' : r.duvod;
      kresliUtvar(); app.zmena();
    });
    $('utUlozit').addEventListener('click', function () {
      const r = j.upravUtvar(otevreny, { nazev: $('utNazev').value, kod: $('utKod').value || null, uzavrena: $('utUzavrena').checked });
      $('utChyba').textContent = r.ok ? 'Uloženo.' : r.duvod;
      kresliUtvar(); app.zmena();
    });
    $('utSmazat').addEventListener('click', function () {
      const u = j.utvar(otevreny);
      if (!window.confirm('Smazat ' + (u.typ === 'plocha' ? 'plochu ' : 'linii ') + u.id + '? Body zůstanou.')) return;
      j.smazUtvar(otevreny);
      $('dlgUtvar').close(); app.zmena();
    });
  });
})();
