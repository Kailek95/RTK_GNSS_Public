// Seznam bodu a detail bodu: uprava popisku, fotky, historie mereni, znovuzamereni, stanoviste zakladny.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  let otevreny = null;

  function kresliSeznam() {
    const j = app.jadro, ul = $('bodySeznam');
    ul.textContent = '';
    $('bodySouhrn').textContent = j.body.length ? 'Celkem ' + j.body.length + ' bodů, nejnovější nahoře. Klepnutím otevřeš detail.' : 'Zatím žádný bod.';
    j.body.slice().reverse().forEach(function (b) {
      const x = j.platne(b.id);
      if (!x) return;
      const o = j.opravene(x), li = app.prvek('li', 'klik'), n = app.pocetFotek[b.id] || 0, hist = j.mereniBodu(b.id).length;
      li.tabIndex = 0; li.setAttribute('role', 'button');
      li.append(app.prvek('div', 'id', x.id + ' · ' + b.popisek),
        app.prvek('div', 'radek2', o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + app.m(o.vyskaNm) + ' n. m.' + (o.opraveno ? ' · opraveno do ' + o.ramec : '')),
        app.prvek('div', 'radek2', app.cas(x.cas) + ' · rozptyl ' + app.cm(x.rozptylPoloha) + (hist > 1 ? ' · měření: ' + hist : '') + (n ? ' · fotek: ' + n : '') + (b.poznamka ? ' · ' + b.poznamka : '')));
      const otevri = function () { app.otevriDetail(b.id); };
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
    $('detPoloha').textContent = o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + app.m(o.vyskaNm) + ' n. m. · ' + app.m(o.vyskaEl) + ' elips.' +
      (o.opraveno ? ' · opraveno do základny ' + o.ramec : '');
    const ul = $('detHistorie');
    ul.textContent = '';
    j.mereniBodu(otevreny).forEach(function (m) {
      const li = app.prvek('li', m.platne ? '' : 'neplatne');
      li.append(app.prvek('div', 'id', m.id + (m.platne ? ' · platné' : ' · nahrazené')),
        app.prvek('div', 'radek2', app.cas(m.cas) + ' · ' + m.vzorku + ' vzorků · rozptyl ' + app.cm(m.rozptylPoloha) +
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
      const v = j.upravBod(otevreny, $('detPopisek').value, $('detPoznamka').value);
      $('detChyba').textContent = v.ok ? '' : v.duvod;
      if (v.ok) { kresliDetail(); app.zmena(); }
    });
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
