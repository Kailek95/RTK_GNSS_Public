// Zaznam trasy: spusteni, pauza, ukonceni, seznam tras, prevod na body. Pravidla jsou v jadro.js.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  let otevrena = null, posledni = 0;

  function doba(s) { s = Math.round(s); return Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; }
  function text(id, t) { if ($(id).textContent !== t) $(id).textContent = t; }

  function kresliBeh(ted) {
    const j = app.jadro, zz = j.zaznam;
    $('trasaBezi').hidden = !zz; $('trasaNova').hidden = !!zz;
    if (!zz) return;
    const s = j.souhrnTrasy(zz.trasa.id), usek = zz.trasa.useky[zz.trasa.useky.length - 1], v = usek[usek.length - 1];
    $('trasaDelka').textContent = app.m(s.delka, 1);
    text('trasaStav', zz.trasa.id + (zz.trasa.nazev ? ' · ' + zz.trasa.nazev : '') + ' · vrcholů ' + s.vrcholu + ' · úseků ' + s.useku +
      (v && !zz.pauza ? ' · poslední vrchol před ' + Math.max(0, Math.round((ted - Date.parse(v.cas)) / 1000)) + ' s' : '') +
      (v && v.h !== null ? ' · přesnost ± ' + app.cm(v.h) : '') + (zz.vyrazeno ? ' · vyřazeno poloh ' + zz.vyrazeno : '') +
      (zz.pauza ? ' · POZASTAVENO' : zz.prerus ? ' · teď bez záznamu (chybí fix nebo přesnost)' : ''));
    $('trasaPauzaDuvod').hidden = !(zz.pauza && zz.duvod);
    if (zz.pauza && zz.duvod) text('trasaPauzaDuvod', zz.duvod);
    text('trasaPauza', zz.pauza ? 'Pokračovat' : 'Pauza');
  }

  function kresliNastaveni() {
    const n = app.jadro.nastaveniTrasy();
    $('trasaVzdalenost').value = n.vzdalenost; $('trasaCas').value = n.cas; $('trasaHranice').value = +(n.hranH * 100).toFixed(1); $('trasaJenFix').checked = n.jenFix;
    app.volby($('trasaKod'), app.polozkyKodu(['', '– bez kódu –']));
  }

  function kresliSeznam() {
    const j = app.jadro, ul = $('trasySeznam');
    ul.textContent = '';
    const hotove = j.trasy.filter(function (t) { return !(j.zaznam && j.zaznam.trasa === t); });
    if (!hotove.length) { ul.append(app.prvek('li', '', 'Zatím žádná trasa.')); return; }
    hotove.slice().reverse().forEach(function (t) {
      const li = app.prvek('li', 'klik'), h = app.prvek('div', 'id'), s = j.souhrnTrasy(t.id);
      li.tabIndex = 0; li.setAttribute('role', 'button');
      if (t.kod) h.append(app.znackaKodu(j.kod(t.kod)));
      h.append(t.id + (t.nazev ? ' · ' + t.nazev : ''));
      li.append(h, app.prvek('div', 'radek2', app.m(s.delka, 1) + ' · vrcholů ' + s.vrcholu + ' · úseků ' + s.useku + ' · ' + app.cas(t.zacatek) + (t.preruseno ? ' · přerušeno zavřením aplikace' : '')));
      const otevri = function () { otevriTrasu(t.id); };
      li.addEventListener('click', otevri);
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); otevri(); } });
      ul.append(li);
    });
  }

  function kresliTrasu() {
    const j = app.jadro, t = j.trasa(otevrena), s = j.souhrnTrasy(otevrena);
    $('trNadpis').textContent = 'Trasa ' + t.id + (t.nazev ? ' · ' + t.nazev : '');
    $('trSouhrn').textContent = 'Délka ' + app.m(s.delka, 2) + ' vodorovně, ' + app.m(s.sikma, 2) + ' po terénu · vrcholů ' + s.vrcholu + ' · úseků ' + s.useku + ' · doba ' + doba(s.doba) +
      ' · základna ' + t.zakladna + (s.nejhorsi !== null ? ' · nejhorší odhad přesnosti ± ' + app.cm(s.nejhorsi) : '') +
      (s.useku > 1 ? ' · mezi úseky je mezera (pauza nebo ztráta fixu), do délky se nepočítá' : '');
    $('trVrchol').max = String(s.vrcholu);
  }
  function otevriTrasu(id) {
    otevrena = id;
    $('trNazev').value = app.jadro.trasa(id).nazev || ''; $('trHlaska').textContent = '';
    kresliTrasu();
    if (!$('dlgTrasa').open) $('dlgTrasa').showModal();
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    const vse = function () { kresliNastaveni(); kresliSeznam(); kresliBeh(Date.now()); };
    const drive = app.priOkne.oknoNastroje;
    app.priOkne.oknoNastroje = function () { if (drive) drive(); vse(); };
    app.poZmene.push(function () { if (!$('oknoNastroje').hidden) { kresliSeznam(); app.volby($('trasaKod'), app.polozkyKodu(['', '– bez kódu –'])); } });
    app.priKresleni.push(function (ted) {
      if ($('oknoNastroje').hidden || ted - posledni < 1000) return;
      posledni = ted; kresliBeh(ted);
    });

    $('trasaStart').addEventListener('click', function () {
      const c = function (id) { return Number(String($(id).value || '0').replace(',', '.')); }, ted = Date.now();
      let v = j.nastavTrasu({ vzdalenost: c('trasaVzdalenost'), cas: c('trasaCas'), hranH: c('trasaHranice') / 100, jenFix: $('trasaJenFix').checked });
      if (v.ok) v = j.zacniTrasu(ted, $('trasaNazev').value, $('trasaKod').value || null);
      $('trasaHlaska').textContent = v.ok ? '' : v.duvod;
      if (v.ok) { $('trasaNazev').value = ''; app.zmena(); }
      kresliBeh(ted);
    });
    $('trasaPauza').addEventListener('click', function () {
      const zz = j.zaznam, ted = Date.now();
      if (!zz) return;
      if (zz.pauza) { const v = j.pokracujTrasu(ted); if (!v.ok) { zz.duvod = v.duvod; } }
      else j.pozastavTrasu(ted, '');
      kresliBeh(ted);
    });
    $('trasaKonec').addEventListener('click', function () {
      const t = j.ukonciTrasu(Date.now());
      kresliBeh(Date.now());
      if (t) { $('trasaHlaska').textContent = 'Trasa ' + t.id + ' uložena.'; app.zmena(); }
    });

    $('trZavrit').addEventListener('click', function () { $('dlgTrasa').close(); });
    $('trPrejmenovat').addEventListener('click', function () { j.prejmenujTrasu(otevrena, $('trNazev').value); kresliTrasu(); app.zmena(); });
    $('trZpusob').addEventListener('change', function () {
      const uhel = this.value === 'uhel';
      $('trHodnotaPopis').textContent = uhel ? 'Nejmenší změna směru (°)' : 'n';
      $('trHodnota').value = uhel ? 20 : 5; $('trHodnota').max = uhel ? 170 : 1000;
    });
    $('trNaBody').addEventListener('click', function () {
      const h = Number($('trHodnota').value), uhel = $('trZpusob').value === 'uhel';
      if (!isFinite(h) || h < 1) { $('trHlaska').textContent = 'Zadej kladné číslo.'; return; }
      const v = j.trasaNaBody(otevrena, uhel ? { uhel: h } : { kazdy: h }, Date.now());
      $('trHlaska').textContent = v.ok ? 'Vytvořeno bodů: ' + v.bodu + (v.linie.length ? ', linie: ' + v.linie.join(', ') : '') + '. Trasa zůstává.' : v.duvod;
      app.zmena();
    });
    $('trNavigovat').addEventListener('click', function () {
      // poradi vrcholu se pocita pres vsechny useky za sebou
      const t = j.trasa(otevrena);
      let n = Math.round(Number($('trVrchol').value)) - 1, nalezen = null;
      t.useky.forEach(function (u, i) { if (nalezen === null && n >= 0) { if (n < u.length) nalezen = { typ: 'vrchol', trasa: t.id, usek: i, index: n }; else n -= u.length; } });
      if (!nalezen) { $('trHlaska').textContent = 'Takový vrchol trasa nemá.'; return; }
      $('dlgTrasa').close();
      app.naviguj(nalezen);
    });
    $('trSmazat').addEventListener('click', function () {
      if (!window.confirm('Smazat trasu ' + otevrena + '? Body z ní vytvořené zůstanou.')) return;
      j.smazTrasu(otevrena);
      $('dlgTrasa').close(); app.zmena();
    });
  });
})();
