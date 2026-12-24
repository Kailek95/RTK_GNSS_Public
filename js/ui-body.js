// Seznam bodu a detail bodu: uprava popisku, fotky, historie mereni, znovuzamereni (roverem i pasmem), kontrolni mereni, stanoviste zakladny.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  let otevreny = null, vybrane = [], kontrolaCas = 0, kontrolaKlic = '';

  function bezFixu() { return app.prvek('span', 'stitek-bezfixu', 'bez fixu'); }
  function vyskaNm(v) { return v === null ? 'bez výšky' : app.m(v) + ' n. m.'; }
  // Bod z delek pasmem se nekontroluje druhym merenim; aplikace jen rekne, kdyz se od te doby zmenily jeho pomocne body.
  function textPrepoctu(m) {
    const q = app.jadro.prepocetNeprimo(m);
    if (!q.zmena || (q.posun !== null && q.posun <= R.jadro.PRAH_USEKU)) return '';
    return q.posun === null ? 'Pomocné body se od té doby změnily a z jejich dnešních poloh už bod spočítat nejde. Uložená poloha zůstává.'
      : 'Pomocné body se od té doby změnily, dnes by z nich bod vyšel o ' + app.cm(q.posun) + ' jinde. Jestli bylo jejich nové měření jen přesnější, otevři „Upravit délky“ a ulož bod znovu. Jestli se pohnul kolík, nech bod, jak je.';
  }
  function textKvality(m) {
    return (typeof m.presnostH === 'number' ? ' · odhad ± ' + app.cm(m.presnostH) + (typeof m.presnostV === 'number' ? ' / ± ' + app.cm(m.presnostV) : '') : '') +
      (m.bezFixu ? ' · bez fixu (' + app.kvalita(m.kvalita) + ')' : '') +
      (m.useku > 1 ? ' · ' + app.pocet(m.useku, 'úsek', 'úseky', 'úseků') + ' po výpadcích fixu, rozdíl ' + app.cm(m.rozdilUseku) + (m.usekyNesedi ? ' (nesedí)' : '') : '');
  }

  // ---------- kontrolni mereni
  // Body, ktere ma aplikace pripominat; s vypnutym nastavenim zadne.
  function pripominane(ted) { return app.jadro.nastaveni().kontrola ? app.jadro.keKontrole(ted) : []; }
  function kresliPripominku(ted) {
    const ke = pripominane(ted), r = $('kontrolaRadek'), klic = ke.map(function (x) { return x.id; }).sort().join();
    r.hidden = !ke.length;
    if (ke.length) {
      const t = 'Ke kontrole: ' + app.pocet(ke.length, 'bod', 'body', 'bodů') + (ke[0].vzdalenost === null ? '' : ' · nejblíž ' + ke[0].id + ' (' + app.m(ke[0].vzdalenost, 0) + ')') + ' ›';
      if (r.textContent !== t) r.textContent = t;
    }
    if (klic !== kontrolaKlic) { kontrolaKlic = klic; if (!$('oknoBody').hidden) kresliSeznam(); }
  }
  function kresliKontrolu(id) {
    const j = app.jadro, k = j.kontrolaBodu(id, Date.now()), x = k.kontrola, p = $('detKontrola');
    const rozdil = x ? app.cm(x.vodorovne) + ', ve výšce o ' + app.cm(Math.abs(x.dVyska)) : '';
    let t = j.platne(id).neprimo ? textPrepoctu(j.platne(id)) : '';
    if (k.stav === 'overeno') t = 'Ověřeno: měření z ' + app.cas(x.cas) + ' se liší jen o ' + rozdil + '.';
    else if (k.stav === 'nesedi') t = 'Kontrola nesedí: měření z ' + app.cas(x.cas) + ' se liší o ' + rozdil + '. Když se bod nepohnul, byl jeden z fixů nejspíš falešný. Změř bod ještě jednou, aspoň hodinu po předchozích měřeních: platí poloha, která se zopakuje.';
    else if (k.stav && j.nastaveni().kontrola) {
      const zak = j.platne(id).zakladna;
      if (!j.srovnatelne(zak, j.meta.aktualniZakladna)) t = 'Kontrolní měření jde udělat jen se základnou ' + zak + ', nebo s takovou, která je s ní svázaná přes známé stanoviště.';
      else if (k.stav === 'zkontrolovat') t = 'Kontrolní měření: zaměř bod znovu. Když poloha vyjde stejně, bude bod ověřený.';
      else t = 'Kontrolní měření má smysl od ' + new Date(k.od).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) + ', kdy budou družice stát jinak.';
    }
    p.hidden = !t; p.textContent = t;
    p.classList.toggle('velky-posun', k.stav === 'nesedi' || (!k.stav && !!t)); p.classList.toggle('dobra-zprava', k.stav === 'overeno');
  }

  function kresliSeznam() {
    const j = app.jadro, ul = $('bodySeznam');
    ul.textContent = '';
    const vyber = $('bodyVyber').checked, ted = Date.now(), ke = pripominane(ted), jenKe = $('bodyKontrola').checked, dal = {};
    ke.forEach(function (x) { dal[x.id] = x.vzdalenost; });
    $('bodyKontrolaRadek').hidden = !ke.length && !jenKe;
    $('bodyKontrolaText').textContent = 'Jen body ke kontrole (' + ke.length + ')';
    vybrane = vybrane.filter(function (id) { return j.bod(id); });
    $('bodySouhrn').textContent = jenKe ? (ke.length ? 'Body k druhému měření, nejbližší nahoře. V detailu bodu dej „Zaměřit znovu“.' : 'Na kontrolu teď žádný bod nečeká.')
      : j.body.length ? 'Celkem ' + j.body.length + ' bodů, nejnovější nahoře. ' + (vyber ? 'Klepáním vybírej body v pořadí, v jakém se mají spojit.' : 'Klepnutím otevřeš detail.') : 'Zatím žádný bod.';
    $('bodySpojit').hidden = !vyber;
    if (vyber) $('bodyHlaska').textContent = vybrane.length ? 'Vybráno: ' + vybrane.join(', ') : 'Zatím nic nevybráno.';
    (jenKe ? ke.map(function (x) { return j.bod(x.id); }) : j.body.slice().reverse()).forEach(function (b) {
      const x = j.platne(b.id);
      if (!x) return;
      const o = j.opravene(x), poradi = vybrane.indexOf(b.id), li = app.prvek('li', 'klik' + (poradi >= 0 ? ' vybrany' : '')), n = app.pocetFotek[b.id] || 0, hist = j.mereniBodu(b.id).length;
      li.tabIndex = 0; li.setAttribute('role', 'button');
      if (vyber) li.setAttribute('aria-pressed', poradi >= 0 ? 'true' : 'false');
      const hl = app.prvek('div', 'id');
      if (b.kod && j.kod(b.kod)) hl.append(app.znackaKodu(j.kod(b.kod)));
      hl.append((poradi >= 0 ? '[' + (poradi + 1) + '] ' : '') + x.id + ' · ' + b.popisek);
      if (x.bezFixu) hl.append(bezFixu());
      if (x.usekyNesedi) hl.append(app.prvek('span', 'stitek-bodu', 'úseky nesedí'));
      if (x.neprimo) hl.append(app.prvek('span', 'stitek-bodu ' + (x.neprimo.nesedi ? 'nesedi' : 'zkontrolovat'), x.neprimo.nesedi ? 'pásmem, délky nesedí' : 'pásmem'));
      const kon = j.kontrolaBodu(b.id, ted).stav;
      if (kon === 'overeno') hl.append(app.prvek('span', 'stitek-bodu overeno', 'ověřeno'));
      else if (kon === 'nesedi') hl.append(app.prvek('span', 'stitek-bodu nesedi', 'kontrola nesedí'));
      else if (b.id in dal) hl.append(app.prvek('span', 'stitek-bodu zkontrolovat', 'zkontrolovat'));
      if (jenKe && dal[b.id] !== null) li.append(app.prvek('div', 'radek2', app.m(dal[b.id], 0) + ' od roveru'));
      li.prepend(hl);
      li.append(
        app.prvek('div', 'radek2', o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + vyskaNm(o.vyskaNm) + (o.opraveno ? ' · opraveno do ' + o.ramec : '')),
        app.prvek('div', 'radek2', app.cas(x.cas) + (x.neprimo ? '' : ' · rozptyl ' + app.cm(x.rozptylPoloha)) + (typeof x.presnostH === 'number' ? ' · odhad ± ' + app.cm(x.presnostH) : '') + (hist > 1 ? ' · měření: ' + hist : '') + (n ? ' · fotek: ' + n : '') + (b.poznamka ? ' · ' + b.poznamka : '')));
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
    $('detKvalita').textContent = 'Platné měření: ' + (x.neprimo ? app.popisNeprimo(x.neprimo) + (x.neprimo.neshoda !== null ? ' · délky se ' + (x.neprimo.nesedi ? 'rozcházejí o ' : 'shodují do ') + app.cm(x.neprimo.neshoda) : '') : x.bezFixu ? 'BEZ RTK FIXU (' + app.kvalita(x.kvalita) + '), jen orientační poloha' : 'RTK fix') +
      (typeof x.presnostH === 'number' ? ' · odhad přesnosti ± ' + app.cm(x.presnostH) + ' vodorovně' + (typeof x.presnostV === 'number' ? ', ± ' + app.cm(x.presnostV) + ' svisle' : '') : ' · bez odhadu přesnosti z roveru') +
      (typeof x.pdopMax === 'number' ? ' · PDOP nejvýš ' + app.cislo(x.pdopMax) : '') + (typeof x.druzicMin === 'number' ? ' · družic nejméně ' + x.druzicMin : '') +
      (b.vytyceni ? ' · vytyčený cíl „' + b.vytyceni.nazev + '“, odchylka ' + app.cm(b.vytyceni.vodorovne) : '') + (b.zTrasy ? ' · vrchol trasy ' + b.zTrasy : '');
    kresliKontrolu(otevreny);
    $('detStanoviste').disabled = !j.muzeBytStanoviste(otevreny);
    $('detPasmem').textContent = x.neprimo ? 'Upravit délky…' : 'Zaměřit pásmem…';
    $('detPoloha').textContent = o.sirka.toFixed(8) + '°, ' + o.delka.toFixed(8) + '° · ' + vyskaNm(o.vyskaNm) + (o.vyskaEl === null ? '' : ' · ' + app.m(o.vyskaEl) + ' elips.') +
      (o.opraveno ? ' · opraveno do základny ' + o.ramec : '');
    const ul = $('detHistorie');
    ul.textContent = '';
    j.mereniBodu(otevreny).forEach(function (m) {
      const li = app.prvek('li', m.platne ? '' : 'neplatne');
      li.append(app.prvek('div', 'id', m.id + (m.platne ? ' · platné' : ' · nahrazené')),
        app.prvek('div', 'radek2', app.cas(m.cas) + ' · ' + (m.neprimo ? app.popisNeprimo(m.neprimo) : m.vzorku + ' vzorků · rozptyl ' + app.cm(m.rozptylPoloha)) + textKvality(m) +
          (m.posun ? ' · posun ' + app.cm(m.posun.vodorovne) + ' proti ' + m.posun.vuci : '')),
        app.prvek('div', 'radek2', (m.neprimo ? 'spočteno ' : 'naměřeno ') + m.sirka.toFixed(8) + '°, ' + m.delka.toFixed(8) + '°' + (m.vyskaEl === null ? '' : ', ' + app.m(m.vyskaEl) + ' elips.')));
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
    app.poZmene.push(function () { kontrolaCas = 0; kresliSeznam(); });
    app.priKresleni.push(function (ted) { if (Math.abs(ted - kontrolaCas) >= 5000) { kontrolaCas = ted; kresliPripominku(ted); } });
    $('kontrolaRadek').addEventListener('click', function () { $('bodyKontrola').checked = true; app.ukazOkno('oknoBody'); });
    $('bodyKontrola').addEventListener('change', kresliSeznam);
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
    $('detPasmem').addEventListener('click', function () { const id = otevreny; $('dlgDetail').close(); app.zamerPasmem(id); });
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
