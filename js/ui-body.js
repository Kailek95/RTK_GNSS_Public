// Seznam bodu a detail bodu: uprava popisku, fotky, historie mereni, znovuzamereni, stanoviste zakladny.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  let otevreny = null, vybrane = [];

  function bezFixu() { return app.prvek('span', 'stitek-bezfixu', 'bez fixu'); }
  function textKvality(m) {
    return (typeof m.presnostH === 'number' ? ' · odhad ± ' + app.cm(m.presnostH) + (typeof m.presnostV === 'number' ? ' / ± ' + app.cm(m.presnostV) : '') : '') +
      (m.bezFixu ? ' · bez fixu (' + app.kvalita(m.kvalita) + ')' : '');
  }

  function kresliSeznam() {
    const j = app.jadro, ul = $('bodySeznam');
    ul.textContent = '';
    const vyber = $('bodyVyber').checked;
    vybrane = vybrane.filter(function (id) { return j.bod(id); });
    $('bodySouhrn').textContent = j.body.length ? 'Celkem ' + j.body.length + ' bodů, nejnovější nahoře. ' + (vyber ? 'Klepáním vybírej body v pořadí, v jakém se mají spojit.' : 'Klepnutím otevřeš detail.') : 'Zatím žádný bod.';
    $('bodySpojit').hidden = !vyber;
    if (vyber) $('bodyHlaska').textContent = vybrane.length ? 'Vybráno: ' + vybrane.join(', ') : 'Zatím nic nevybráno.';
    j.body.slice().reverse().forEach(function (b) {
      const x = j.platne(b.id);
      if (!x) return;
      const o = j.opravene(x), poradi = vybrane.indexOf(b.id), li = app.prvek('li', 'klik' + (poradi >= 0 ? ' vybrany' : '')), n = app.pocetFotek[b.id] || 0, hist = j.mereniBodu(b.id).length;
      li.tabIndex = 0; li.setAttribute('role', 'button');
      if (vyber) li.setAttribute('aria-pressed', poradi >= 0 ? 'true' : 'false');
      const hl = app.prvek('div', 'id');
      if (b.kod && j.kod(b.kod)) hl.append(app.znackaKodu(j.kod(b.kod)));
      hl.append((poradi >= 0 ? '[' + (poradi + 1) + '] ' : '') + x.id + ' · ' + b.popisek);
      if (x.bezFixu) hl.append(bezFixu());
      li.append(hl,
        app.prvek('div', 'radek2', o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + app.m(o.vyskaNm) + ' n. m.' + (o.opraveno ? ' · opraveno do ' + o.ramec : '')),
        app.prvek('div', 'radek2', app.cas(x.cas) + ' · rozptyl ' + app.cm(x.rozptylPoloha) + (typeof x.presnostH === 'number' ? ' · odhad ± ' + app.cm(x.presnostH) : '') + (hist > 1 ? ' · měření: ' + hist : '') + (n ? ' · fotek: ' + n : '') + (b.poznamka ? ' · ' + b.poznamka : '')));
      const otevri = function () {
        if (!$('bodyVyber').checked) { app.otevriDetail(b.id); return; }
        const i = vybrane.indexOf(b.id);
        if (i >= 0) vybrane.splice(i, 1); else vybrane.push(b.id);
        kresliSeznam();
      };
      li.addEventListener('click', otevri);
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); otevri(); } });
      ul.append(li);
    });
  }

  async function kresliFotky() {
    const fotky = app.ukladaSe ? await app.sklad.fotkyBodu(otevreny) : [];
    app.pocetFotek[otevreny] = fotky.length;
    app.nahledy($('detFotky'), fotky, function (f) {
      app.ukazFotku(f.data, async function () { await app.sklad.smazFotku(f.klic); await kresliFotky(); kresliSeznam(); });
    });
    if (!fotky.length) $('detFotky').textContent = 'Žádné fotky.';
  }

  function kresliDetail() {
    const j = app.jadro, b = j.bod(otevreny), x = j.platne(otevreny), o = j.opravene(x);
    $('detNadpis').textContent = b.id + ' · ' + b.popisek;
    $('detKvalita').textContent = 'Platné měření: ' + (x.bezFixu ? 'BEZ RTK FIXU (' + app.kvalita(x.kvalita) + '), jen orientační poloha' : 'RTK fix') +
      (typeof x.presnostH === 'number' ? ' · odhad přesnosti ± ' + app.cm(x.presnostH) + ' vodorovně' + (typeof x.presnostV === 'number' ? ', ± ' + app.cm(x.presnostV) + ' svisle' : '') : ' · bez odhadu přesnosti z roveru') +
      (typeof x.pdopMax === 'number' ? ' · PDOP nejvýš ' + app.cislo(x.pdopMax) : '') + (typeof x.druzicMin === 'number' ? ' · družic nejméně ' + x.druzicMin : '') +
      (b.vytyceni ? ' · vytyčený cíl „' + b.vytyceni.nazev + '“, odchylka ' + app.cm(b.vytyceni.vodorovne) : '') + (b.zTrasy ? ' · vrchol trasy ' + b.zTrasy : '');
    $('detStanoviste').disabled = !j.muzeBytStanoviste(otevreny);
    $('detPoloha').textContent = o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + app.m(o.vyskaNm) + ' n. m. · ' + app.m(o.vyskaEl) + ' elips.' +
      (o.opraveno ? ' · opraveno do základny ' + o.ramec : '');
    const ul = $('detHistorie');
    ul.textContent = '';
    j.mereniBodu(otevreny).forEach(function (m) {
      const li = app.prvek('li', m.platne ? '' : 'neplatne');
      li.append(app.prvek('div', 'id', m.id + (m.platne ? ' · platné' : ' · nahrazené')),
        app.prvek('div', 'radek2', app.cas(m.cas) + ' · ' + m.vzorku + ' vzorků · rozptyl ' + app.cm(m.rozptylPoloha) + textKvality(m) +
          (m.posun ? ' · posun ' + app.cm(m.posun.vodorovne) + ' proti ' + m.posun.vuci : '')),
        app.prvek('div', 'radek2', 'naměřeno ' + m.sirka.toFixed(8) + '°, ' + m.delka.toFixed(8) + '°, ' + app.m(m.vyskaEl) + ' elips.'));
      ul.append(li);
    });
  }

  app.otevriDetail = function (id) {
    if (!app.jadro.bod(id)) return;
    otevreny = id;
    const b = app.jadro.bod(id);
    $('detPopisek').value = b.popisek; $('detPoznamka').value = b.poznamka || ''; $('detChyba').textContent = '';
    app.volby($('detKod'), app.polozkyKodu(['', '– bez kódu –']), b.kod || '');
    app.kresliPole($('detPole'), app.jadro.kod(b.kod), b.hodnoty, 'dp');
    app.volby($('detVzdK'), [['', '– vyber –'], ['rover', 'Rover (aktuální poloha)']].concat(app.polozkyBodu().filter(function (x) { return x[0] !== id; })), '');
    $('detVzdVysledek').textContent = '';
    kresliDetail(); kresliFotky();
    if (!$('dlgDetail').open) $('dlgDetail').showModal();
  };

  async function pridej(vstup) {
    if (!app.ukladaSe) return;
    for (const s of Array.from(vstup.files)) await app.sklad.pridejFotku(otevreny, await app.zmensi(s));
    vstup.value = '';
    await kresliFotky(); kresliSeznam();
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    app.priOkne.oknoBody = kresliSeznam;
    app.poZmene.push(kresliSeznam);
    $('detUlozit').addEventListener('click', function () {
      const kod = $('detKod').value;
      const v = j.upravBod(otevreny, $('detPopisek').value, $('detPoznamka').value, { kod: kod || null, hodnoty: app.ctiPole($('detPole'), j.kod(kod)) });
      $('detChyba').textContent = v.ok ? '' : v.duvod;
      if (v.ok) { kresliDetail(); app.zmena(); }
    });
    $('detKod').addEventListener('change', function () { app.kresliPole($('detPole'), j.kod(this.value), j.bod(otevreny).hodnoty, 'dp'); });
    const vzdalenost = function () {
      const k = $('detVzdK').value, ted = Date.now();
      if (!k) { $('detVzdVysledek').textContent = ''; return; }
      const b = app.polohaVyberu(k, ted);
      if (b) app.kresliMezi($('detVzdVysledek'), j.polohaBodu(otevreny), b); else $('detVzdVysledek').textContent = 'Rover teď neposílá polohu.';
    };
    $('detVzdK').addEventListener('change', vzdalenost);
    setInterval(function () { if ($('dlgDetail').open && $('detVzdK').value === 'rover') vzdalenost(); }, 1000);
    $('detNavigovat').addEventListener('click', function () { const id = otevreny; $('dlgDetail').close(); app.naviguj({ typ: 'bod', id: id }); });
    $('bodyVyber').addEventListener('change', function () { vybrane = []; $('bodyHlaska').textContent = ''; kresliSeznam(); });
    const spoj = function (typ) {
      const v = app.zalozUtvar(typ, vybrane);
      if (!v.ok) { $('bodyHlaska').textContent = v.duvod; return; }
      vybrane = []; $('bodyVyber').checked = false; kresliSeznam();
      $('bodyHlaska').textContent = 'Založeno: ' + v.id + '.';
    };
    $('bodyLinie').addEventListener('click', function () { spoj('linie'); });
    $('bodyPlocha').addEventListener('click', function () { spoj('plocha'); });
    $('detFoto').addEventListener('change', function () { pridej(this); });
    $('detGalerie').addEventListener('change', function () { pridej(this); });
    $('detZavrit').addEventListener('click', function () { $('dlgDetail').close(); });
    $('detZnovu').addEventListener('click', function () {
      const id = otevreny;
      $('dlgDetail').close();
      if (!app.zamerZnovu(id)) { app.otevriDetail(id); $('detZnovuDuvod').textContent = j.muzeMerit(Date.now()).duvod; }
    });
    $('detStanoviste').addEventListener('click', function () {
      const b = j.bod(otevreny), s = R.zakladna.souborZBodu(b, j.opravene(j.platne(otevreny)), new Date().toISOString());
      app.stahni('stanoviste-' + b.id + '.json', JSON.stringify(s, null, 2), 'application/json');
      $('detZnovuDuvod').textContent = 'Soubor stažen. Po přesunu základny na tento bod ho načti na kartě Základna (způsob 2) a zadej výšku antény.';
    });
    setInterval(function () {
      if (!$('dlgDetail').open) return;
      const mm = j.muzeMerit(Date.now());
      $('detZnovu').disabled = !mm.ok;
      if (!mm.ok && !/Soubor stažen/.test($('detZnovuDuvod').textContent)) $('detZnovuDuvod').textContent = mm.duvod;
      if (mm.ok && !/Soubor stažen/.test($('detZnovuDuvod').textContent)) $('detZnovuDuvod').textContent = '';
    }, 500);
  });
})();
