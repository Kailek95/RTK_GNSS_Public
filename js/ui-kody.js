// Kody (typy) bodu: pole kodu ve formulari bodu, sprava kodu na karte Vice, soubor s kody.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  const TYPY = { text: 'text', cislo: 'číslo', vyber: 'výběr z možností', ano_ne: 'ano / ne' };
  let upravovany = null, poradi = 0;

  // Barevna znacka kodu se zkratkou.
  app.znackaKodu = function (kod) {
    const s = app.prvek('span', 'znacka-kodu', kod ? kod.zkratka || '\u00a0' : '–');
    s.style.background = kod ? kod.barva : '#55625A';
    return s;
  };

  // Vykresli vstupy pro pole kodu; hodnoty = dosud ulozene. predpona odlisuje id vstupu v ruznych dialozich.
  app.kresliPole = function (kam, kod, hodnoty, predpona) {
    kam.textContent = '';
    if (!kod || !kod.pole.length) return;
    const obal = app.prvek('div', 'pole-kodu'), h = hodnoty || {};
    kod.pole.forEach(function (f) {
      const id = predpona + '-' + f.klic, l = app.prvek('label', '', f.nazev + (f.jednotka ? ' (' + f.jednotka + ')' : '') + (f.povinne ? ' *' : ''));
      let v;
      l.htmlFor = id;
      if (f.typ === 'vyber' || f.typ === 'ano_ne') {
        v = document.createElement('select');
        const moznosti = f.typ === 'ano_ne' ? [['', '–'], ['ano', 'ano'], ['ne', 'ne']] : [['', '–']].concat(f.moznosti.map(function (m) { return [m, m]; }));
        const ted = f.typ === 'ano_ne' ? (h[f.klic] === true ? 'ano' : h[f.klic] === false ? 'ne' : '') : h[f.klic] === undefined ? '' : String(h[f.klic]);
        // drive ulozena hodnota, ktera uz mezi moznostmi neni, se nesmi ztratit
        if (ted && !moznosti.some(function (m) { return m[0] === ted; })) moznosti.push([ted, ted]);
        app.volby(v, moznosti, ted);
      } else {
        v = document.createElement('input');
        v.type = 'text'; v.autocomplete = 'off'; v.maxLength = 200;
        if (f.typ === 'cislo') v.inputMode = 'decimal';
        v.value = h[f.klic] === undefined || h[f.klic] === null ? '' : String(h[f.klic]).replace('.', f.typ === 'cislo' ? ',' : '.');
      }
      v.id = id; v.dataset.klic = f.klic;
      obal.append(l, v);
    });
    kam.append(obal);
  };
  // Precte hodnoty poli z formulare; kontrolu dela jadro.
  app.ctiPole = function (kam, kod) {
    const ven = {};
    if (!kod) return ven;
    kam.querySelectorAll('[data-klic]').forEach(function (v) {
      const f = kod.pole.find(function (x) { return x.klic === v.dataset.klic; });
      if (!f) return;
      ven[f.klic] = f.typ === 'ano_ne' ? (v.value === 'ano' ? true : v.value === 'ne' ? false : '') : v.value;
    });
    return ven;
  };
  // Polozky vyberu kodu; prvni = volitelna prvni polozka [hodnota, text].
  app.polozkyKodu = function (prvni) {
    return (prvni ? [prvni] : []).concat(app.jadro.kody().map(function (k) { return [k.id, k.nazev]; }));
  };

  function kresliSeznam() {
    const j = app.jadro, ul = $('kodySeznam');
    ul.textContent = '';
    j.kody().forEach(function (k) {
      const li = app.prvek('li', 'klik'), h = app.prvek('div', 'id'), n = j.pouzitiKodu(k.id);
      li.tabIndex = 0; li.setAttribute('role', 'button');
      h.append(app.znackaKodu(k), k.nazev);
      li.append(h, app.prvek('div', 'radek2', k.geometrie + ' · polí: ' + k.pole.length + ' · použito: ' + n + '×'));
      const otevri = function () { otevriKod(k.id); };
      li.addEventListener('click', otevri);
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); otevri(); } });
      ul.append(li);
    });
  }

  function radekPole(f) {
    const li = document.createElement('li'), c = ++poradi;
    const vstup = function (popis, trida, hodnota, max) {
      const l = app.prvek('label', '', popis), i = document.createElement('input');
      i.type = 'text'; i.className = trida; i.value = hodnota || ''; i.maxLength = max; i.autocomplete = 'off'; i.id = 'kdp' + c + trida; l.htmlFor = i.id;
      li.append(l, i);
    };
    li.dataset.klic = f.klic || '';
    vstup('Název pole', 'p-nazev', f.nazev, 40);
    const lt = app.prvek('label', '', 'Typ'), t = document.createElement('select');
    t.className = 'p-typ'; t.id = 'kdp' + c + 'typ'; lt.htmlFor = t.id;
    app.volby(t, Object.keys(TYPY).map(function (k) { return [k, TYPY[k]]; }), f.typ || 'text');
    li.append(lt, t);
    vstup('Jednotka (nepovinná)', 'p-jednotka', f.jednotka, 10);
    vstup('Možnosti výběru oddělené čárkou', 'p-moznosti', (f.moznosti || []).join(', '), 400);
    const lz = app.prvek('label', 'zatrzitko'), z = document.createElement('input');
    z.type = 'checkbox'; z.className = 'p-povinne'; z.checked = !!f.povinne;
    lz.append(z, ' Povinné');
    const b = app.prvek('button', 'tl tl-nebezpecne', 'Odebrat pole');
    b.type = 'button';
    b.addEventListener('click', function () { li.remove(); });
    li.append(lz, b);
    return li;
  }

  function otevriKod(id) {
    const j = app.jadro, k = id ? j.kod(id) : { nazev: '', zkratka: '', barva: '#1F6B45', geometrie: 'bod', vzor: R.kody.VZOR, pole: [] };
    upravovany = id || null;
    $('kdNadpis').textContent = id ? 'Kód: ' + k.nazev : 'Nový kód';
    $('kdNazev').value = k.nazev; $('kdZkratka').value = k.zkratka; $('kdBarva').value = k.barva; $('kdGeometrie').value = k.geometrie; $('kdVzor').value = k.vzor;
    $('kdPole').textContent = '';
    k.pole.forEach(function (f) { $('kdPole').append(radekPole(f)); });
    $('kdChyba').textContent = '';
    $('kdPrevodRadek').hidden = !id; $('kdSmazat').hidden = !id;
    if (id) app.volby($('kdPrevod'), j.kody().filter(function (x) { return x.id !== id; }).map(function (x) { return [x.id, x.nazev]; }));
    if (!$('dlgKod').open) $('dlgKod').showModal();
  }

  function zFormulare() {
    const pole = [];
    $('kdPole').querySelectorAll('li').forEach(function (li) {
      const q = function (t) { return li.querySelector('.' + t); };
      pole.push({ klic: li.dataset.klic || undefined, nazev: q('p-nazev').value, typ: q('p-typ').value, jednotka: q('p-jednotka').value,
        moznosti: q('p-moznosti').value, povinne: q('p-povinne').checked });
    });
    return { nazev: $('kdNazev').value, zkratka: $('kdZkratka').value, barva: $('kdBarva').value, geometrie: $('kdGeometrie').value, vzor: $('kdVzor').value, pole: pole };
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    app.poZmene.push(kresliSeznam);
    $('kodNovy').addEventListener('click', function () { otevriKod(null); });
    $('kdPridatPole').addEventListener('click', function () { $('kdPole').append(radekPole({})); });
    $('kdZavrit').addEventListener('click', function () { $('dlgKod').close(); });
    $('kdUlozit').addEventListener('click', function () {
      const v = j.ulozKod(zFormulare(), upravovany);
      if (!v.ok) { $('kdChyba').textContent = v.duvod; return; }
      $('dlgKod').close();
      $('kodyHlaska').textContent = 'Kód uložen.';
      app.zmena();
    });
    $('kdSmazat').addEventListener('click', function () {
      const v = j.smazKod(upravovany);
      if (!v.ok) { $('kdChyba').textContent = v.duvod; return; }
      $('dlgKod').close();
      $('kodyHlaska').textContent = 'Kód smazán.';
      app.zmena();
    });
    $('kdPrevest').addEventListener('click', function () {
      const na = $('kdPrevod').value, cil = j.kod(na);
      if (!cil || !window.confirm('Převést všechny body, linie, plochy a trasy s kódem „' + j.kod(upravovany).nazev + '“ na kód „' + cil.nazev + '“? Uložené hodnoty polí zůstanou.')) return;
      const v = j.prevedKod(upravovany, na);
      $('kdChyba').textContent = v.ok ? 'Převedeno: ' + v.pocet + '.' : v.duvod;
      app.zmena();
    });
    $('kodyExport').addEventListener('click', function () {
      app.stahni('kody-' + R.exp.slug(app.projekt.nazev) + '.json', JSON.stringify(R.kody.soubor(j.kody(), Date.now()), null, 2), 'application/json');
      $('kodyHlaska').textContent = 'Soubor s kódy stažen.';
    });
    $('kodyImport').addEventListener('change', async function () {
      const f = this.files[0];
      if (!f) return;
      try {
        const v = j.pridejKody(R.kody.ctiSoubor(await f.text()));
        $('kodyHlaska').textContent = 'Přidáno kódů: ' + v.pridano + (v.preskoceno ? ', přeskočeno (už v projektu jsou): ' + v.preskoceno : '') + '.';
        app.zmena();
      } catch (e) { $('kodyHlaska').textContent = 'Kódy se nepodařilo načíst: ' + e.message; }
      this.value = '';
    });
  });
})();
