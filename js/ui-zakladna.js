// Obrazovka Zakladna: udaje a export polohy, tri zpusoby urceni polohy, navazani zakladen, znamy bod.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$, Z = R.zakladna;
  const ZPUSOB = { zprumerovani: 'zprůměrovaná', vysilana: 'zprůměrovaná', soubor: 'ze souboru', znamy_bod: 'podle známého bodu' };
  const POLOMER = 2000, DALEKO = 300;
  let vyplneno = null, nacteny = null, odeslano = 0, navrh = null, oprava = null, znamy = null;

  function znamenko(v) { return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3).replace('.', ','); }

  function kresli() {
    const j = app.jadro, z = j.aktualni();
    $('zaklUdaje').hidden = !z;
    if (z) {
      $('zaklNadpis').textContent = 'Aktuální základna ' + z.id;
      $('zaklInfo').textContent = z.sirka.toFixed(8) + '°, ' + z.delka.toFixed(8) + '° · ' + app.m(z.vyska) + ' elips. · ' + (ZPUSOB[z.zpusob] || z.zpusob) +
        (z.znamyBod ? ' (' + z.znamyBod.oznaceni + ')' : '') + ' · potvrzena ' + app.cas(z.potvrzena) +
        (j.stavZakladny !== 'ok' ? ' · právě teď ji rover nepřijímá nebo čeká na rozhodnutí' : '');
      if (vyplneno !== z.id) {
        $('zaklVyska').value = typeof z.vyskaAnteny === 'number' ? z.vyskaAnteny : '';
        $('zaklPopis').value = z.popis || '';
        $('zaklHlaska').textContent = '';
        vyplneno = z.id;
      }
    } else {
      $('zaklNadpis').textContent = 'Aktuální základna';
      $('zaklInfo').textContent = 'Zatím žádná potvrzená základna.';
    }
    const ul = $('zakladnySeznam');
    ul.textContent = '';
    if (!j.zakladny.length) ul.append(app.prvek('li', '', 'Zatím žádná základna.'));
    j.zakladny.forEach(function (b) {
      const li = app.prvek('li', 'zakl'), bodu = j.mereni.filter(function (m) { return m.zakladna === b.id; }).length;
      li.append(app.prvek('div', 'id', b.id + (z && b.id === z.id ? ' · aktuální' : '')),
        app.prvek('div', 'radek2', (ZPUSOB[b.zpusob] || b.zpusob) + ' · měření: ' + bodu + ' · potvrzena ' + app.cas(b.potvrzena) + (b.popis ? ' · ' + b.popis : '')),
        app.prvek('div', 'radek2', b.sirka.toFixed(8) + '°, ' + b.delka.toFixed(8) + '° · ' + app.m(b.vyska) + ' elips.'));
      if (b.navazani) {
        const n = b.navazani, vel = Math.hypot(n.e, n.n, n.u);
        li.append(app.prvek('div', 'radek2', 'Navázána na ' + n.na + ': oprava ' + app.m(vel, 3) +
          (n.zdroj === 'spolecne_body' ? ' ze ' + n.bodu + ' společných bodů, neshoda ' + app.cm(n.neshoda) : n.zdroj === 'znamy_bod' ? ' podle známého bodu' : ' (stanoviště zaměřené předem)')));
        const t = app.prvek('button', 'tl', 'Zrušit navázání');
        t.addEventListener('click', function () { j.zrusNavazani(b.id); app.zmena(); });
        li.append(t);
      } else if (z && b.id !== z.id) {
        const t = app.prvek('button', 'tl', 'Navázat ' + b.id + ' na ' + z.id);
        t.addEventListener('click', function () { otevriNavazani(b.id, z.id); });
        li.append(t);
      }
      if (z && b.id !== z.id && !z.navazani) {
        const t2 = app.prvek('button', 'tl', 'Navázat ' + z.id + ' na ' + b.id);
        t2.addEventListener('click', function () { otevriNavazani(z.id, b.id); });
        li.append(' ', t2);
      }
      ul.append(li);
    });
  }

  // ---------- stav odeslani polohy zakladne
  app.kresliOdeslani = function () {
    const j = app.jadro, p = $('odeslaniStav');
    let t = '';
    if (j.ocekavana) {
      if (j.navrh && j.navrh.overeno) t = 'Základna vysílá odeslanou polohu. Potvrď výzvu na kartě Měření.';
      else if (Date.now() - odeslano > 60000) t = 'Základna ani po minutě nevysílá odeslanou polohu. Zkontroluj spojení se základnou a zkus to znovu.';
      else t = 'Poloha odeslána základně. Čekám, až ji začne vysílat (obvykle do půl minuty).';
    } else if (odeslano < 0 && Date.now() + odeslano < 20000) t = 'Příkaz ke zprůměrování odeslán. Základna teď několik minut průměruje; až začne vysílat, objeví se výzva.';
    p.hidden = !t;
    if (p.textContent !== t) p.textContent = t;
  };

  // ---------- navazani
  function otevriNavazani(od, na) {
    const j = app.jadro;
    navrh = j.navrhNavazani(od, na);
    $('navNadpis').textContent = 'Navázat ' + od + ' na ' + na;
    $('navText').textContent = 'Body změřené se základnou ' + od + ' se posunou tak, aby seděly na měření se základnou ' + na + '. Naměřené souřadnice se nemění, oprava se uloží k základně a jde zrušit.';
    const ul = $('navBody');
    ul.textContent = '';
    navrh.body.forEach(function (b) {
      const li = app.prvek('li');
      li.append(app.prvek('div', 'id', b.bod + ' · ' + b.popisek),
        app.prvek('div', 'radek2', 'východ ' + znamenko(b.e) + ' m, sever ' + znamenko(b.n) + ' m, výška ' + znamenko(b.u) + ' m · odchylka od průměru ' + app.cm(b.odchylka)));
      ul.append(li);
    });
    let v;
    if (navrh.cyklus) v = 'Základna ' + na + ' je už navázaná na ' + od + '. Nejdřív to navázání zruš.';
    else if (navrh.malo) v = 'Společných bodů: ' + navrh.body.length + '. K navázání zaměř s oběma základnami aspoň 2 stejné body (tlačítko „Zaměřit znovu“ v detailu bodu).';
    else v = 'Oprava ' + app.m(navrh.velikost, 3) + ' (východ ' + znamenko(navrh.oprava.e) + ', sever ' + znamenko(navrh.oprava.n) + ', výška ' + znamenko(navrh.oprava.u) + '). Největší neshoda bodů ' + app.cm(navrh.neshoda) + '.' +
      (navrh.velka ? ' Neshoda je přes 3 cm: některý bod je nejspíš zaměřený špatně.' : '');
    $('navVysledek').textContent = v;
    $('navVysledek').classList.toggle('velky-posun', navrh.velka || navrh.malo || navrh.cyklus);
    $('navUlozit').disabled = navrh.malo || navrh.cyklus;
    $('navChyba').textContent = '';
    $('dlgNavazani').showModal();
  }

  // ---------- znamy bod
  function kresliSeznamBodu(body) {
    const ul = $('znSeznam');
    ul.textContent = '';
    body.forEach(function (b) {
      const li = app.prvek('li');
      li.append(app.prvek('div', 'id', b.oznaceni + (b.katastr ? ' · ' + b.katastr : '')),
        app.prvek('div', 'radek2', app.m(b.vzdalenost, 0) + ' od základny' + (b.vzdalenost > DALEKO ? ' · daleko, ověř dosah rádia' : '') + ' · ' + b.sirka.toFixed(8) + '°, ' + b.delka.toFixed(8) + '°, ' + app.m(b.vyska, 3)));
      if (/^https:\/\//.test(b.udaje)) {
        const a = app.prvek('a', '', 'Geodetické údaje');
        a.href = b.udaje; a.target = '_blank'; a.rel = 'noopener';
        li.append(a);
      }
      const t = app.prvek('button', 'tl', 'Vybrat');
      t.addEventListener('click', function () {
        $('znOznaceni').value = b.oznaceni; $('znSirka').value = b.sirka; $('znDelka').value = b.delka; $('znVyska').value = b.vyska;
        resetMereni();
      });
      li.append(document.createElement('br'), t);
      ul.append(li);
    });
  }

  function resetMereni() {
    oprava = null; znamy = null;
    $('znVysledek').hidden = true; $('znPoslat').disabled = true; $('znPruh').style.width = '0'; $('znChyba').textContent = ''; $('znPrubehText').textContent = '';
  }

  function ctiZnamy() {
    const b = Number($('znSirka').value), l = Number($('znDelka').value), h = Number($('znVyska').value);
    if ($('znSirka').value === '' || $('znDelka').value === '' || $('znVyska').value === '' || !isFinite(b) || !isFinite(l) || !isFinite(h) || Math.abs(b) > 90 || Math.abs(l) > 180)
      return null;
    return { oznaceni: $('znOznaceni').value.trim() || 'známý bod', sirka: b, delka: l, vyska: h };
  }

  // Vola se z hlavni smycky: prubeh zamereni znameho bodu.
  app.kresliZnamy = function (ted) {
    const j = app.jadro, p = j.prumer;
    if (!p || p.ucel !== 'znamy') return;
    $('znPruh').style.width = Math.round(j.podilPrumeru(ted) * 100) + '%';
    const t0 = app.textPrubehu(ted);
    if ($('znPrubehText').textContent !== t0) $('znPrubehText').textContent = t0;
    if (p.chyba) { $('znChyba').textContent = p.chyba; j.zahodPrumer(); return; }
    if (!p.vysledek) return;
    const z = j.aktualni(), v = p.vysledek;
    j.zahodPrumer();
    if (!z || !znamy) return;
    if (v.usekyNesedi) {       // z falesneho fixu by se posunula cela zakladna, proto tady potvrzeni nestaci
      $('znChyba').textContent = 'Po výpadku fixu vyšla poloha jinak ' + app.textUseku(v.rozdilUseku, v.rozdilUsekuV) + '. Jeden z fixů je nejspíš falešný, poloha základny se z toho spočítat nedá. Zaměř značku znovu.';
      return;
    }
    oprava = Z.opravaZnamyBod(znamy, v, z);
    let t = 'Oprava základny ' + app.m(oprava.velikost, 3) + ' (východ ' + znamenko(oprava.enu.e) + ', sever ' + znamenko(oprava.enu.n) + ', výška ' + znamenko(oprava.enu.u) + '). Rozptyl měření ' + app.cm(v.rozptylPoloha) + '.';
    const moc = oprava.velikost > 100;
    if (moc) t += ' Oprava přes 100 m není možná: zkontroluj souřadnice a že stojíš na správném bodě.';
    else if (oprava.velikost > 10) t += ' Oprava je nezvykle velká, zkontroluj souřadnice bodu.';
    $('znVysledek').textContent = t; $('znVysledek').hidden = false;
    $('znVysledek').classList.toggle('velky-posun', oprava.velikost > 10);
    $('znPoslat').disabled = moc;
  };

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    app.priOkne.oknoZakladna = kresli;
    app.poZmene.push(kresli);

    $('zaklUlozit').addEventListener('click', function () {
      const z = j.aktualni(), v = $('zaklVyska').value === '' ? null : Number($('zaklVyska').value);
      if (!z) return;
      if (v !== null && (!isFinite(v) || v < 0 || v > 10)) { $('zaklHlaska').textContent = 'Výška antény musí být 0 až 10 m.'; return; }
      j.nastavZakladnu(z.id, { vyskaAnteny: v, popis: $('zaklPopis').value.trim() });
      $('zaklHlaska').textContent = 'Uloženo.';
      app.zmena();
    });
    $('zaklExport').addEventListener('click', function () {
      const z = j.aktualni();
      try {
        app.stahni('zakladna-' + z.id + '.json', JSON.stringify(Z.soubor(z), null, 2), 'application/json');
        $('zaklHlaska').textContent = 'Soubor zakladna-' + z.id + '.json stažen. Místo označ kolíkem, ať jde příště použít způsob 2.';
      } catch (e) { $('zaklHlaska').textContent = e.message + ' Pak dej „Uložit údaje“.'; }
    });

    $('svinStart').addEventListener('click', async function () {
      if (!window.confirm('Základna zahodí dosavadní polohu a několik minut bude průměrovat novou. Po dobu průměrování nejde měřit. Pokračovat?')) return;
      try { j.zrusOcekavani(); await app.posli(Z.prikazyZprumerovani()); odeslano = -Date.now(); }
      catch (e) { window.alert(e.message); }
    });

    $('souborPolohy').addEventListener('change', async function () {
      nacteny = null; $('souborPoslat').disabled = true;
      const f = this.files[0];
      if (!f) { $('souborInfo').textContent = ''; return; }
      try {
        nacteny = Z.ctiSoubor(await f.text());
        $('souborInfo').textContent = (nacteny.id ? 'Základna ' + nacteny.id : 'Stanoviště z bodu') + (nacteny.popis ? ' · ' + nacteny.popis : '') +
          (typeof nacteny.sirka === 'number' ? ' · ' + nacteny.sirka.toFixed(8) + '°, ' + nacteny.delka.toFixed(8) + '°' : '') +
          (nacteny.vyska_anteny ? ' · tehdy anténa ' + app.m(nacteny.vyska_anteny, 3) + ' nad značkou' : '');
        $('souborPoslat').disabled = false;
      } catch (e) { $('souborInfo').textContent = e.message; }
    });
    $('souborPoslat').addEventListener('click', async function () {
      const v = Number($('souborVyska').value);
      if (!nacteny) return;
      if ($('souborVyska').value === '' || !isFinite(v) || v < 0 || v > 10) { $('souborInfo').textContent = 'Zadej dnešní výšku antény nad značkou (0 až 10 m).'; return; }
      const pos = Z.antena(nacteny, v), stara = nacteny.id ? j.zakladna(nacteny.id) : null;
      let jako = null;
      if (stara && typeof stara.vyskaAnteny === 'number') {
        const zn = R.geo.posunSvisle(stara, -stara.vyskaAnteny);
        if (R.geo.vzdalenost(zn, { x: nacteny.znacka[0], y: nacteny.znacka[1], z: nacteny.znacka[2] }) <= R.jadro.PRAH_ZAKLADNA) jako = stara.id;
      }
      j.ocekavej(pos, 'soubor', { vyskaAnteny: v, popis: nacteny.popis || '', puvod: nacteny.id || null, navazatNa: nacteny.zpusob === 'bod' ? nacteny.ramec : undefined }, jako);
      try { await app.posli(Z.prikazyPevna(pos)); odeslano = Date.now(); }
      catch (e) { j.zrusOcekavani(); $('souborInfo').textContent = e.message; }
    });

    $('navUlozit').addEventListener('click', function () {
      const v = j.ulozNavazani(navrh, Date.now());
      if (!v.ok) { $('navChyba').textContent = v.duvod; return; }
      $('dlgNavazani').close(); app.zmena();
    });
    $('navZavrit').addEventListener('click', function () { $('dlgNavazani').close(); });

    $('znamyOtevrit').addEventListener('click', function () {
      resetMereni();
      $('znStav').textContent = j.stavZakladny === 'ok' ? '' : 'Nejdřív musí být potvrzená základna, kterou rover právě přijímá.';
      try { const u = JSON.parse(localStorage.getItem('rtk-body-zhb') || 'null'); if (u && u.body) { kresliSeznamBodu(u.body); $('znStav').textContent = 'Naposledy načtený seznam (' + app.cas(u.cas) + '). © ČÚZK'; } } catch (e) { /* bez pameti */ }
      $('dlgZnamy').showModal();
    });
    $('znNacist').addEventListener('click', async function () {
      const z = j.aktualni();
      if (!z) { $('znStav').textContent = 'Není potvrzená základna.'; return; }
      $('znStav').textContent = 'Načítám…';
      try {
        const o = await fetch(Z.adresaBodovychPoli(z.sirka, z.delka, POLOMER));
        if (!o.ok) throw new Error('služba odpověděla ' + o.status);
        const body = Z.bodyZOdpovedi(await o.json(), z, POLOMER);
        kresliSeznamBodu(body);
        $('znStav').textContent = body.length ? 'Zhušťovací body do 2 km od základny: ' + body.length + '. © ČÚZK' : 'Do 2 km od základny není žádný zhušťovací bod určený v ETRS89. Zadej bod ručně.';
        try { localStorage.setItem('rtk-body-zhb', JSON.stringify({ cas: new Date().toISOString(), body: body })); } catch (e) { /* bez pameti */ }
      } catch (e) { $('znStav').textContent = 'Databázi se nepodařilo načíst (' + e.message + '). Zadej souřadnice bodu ručně.'; }
    });
    ['znSirka', 'znDelka', 'znVyska'].forEach(function (id) { $(id).addEventListener('input', resetMereni); });
    $('znMerit').addEventListener('click', function () {
      resetMereni();
      znamy = ctiZnamy();
      if (!znamy) { $('znChyba').textContent = 'Vyplň šířku, délku a elipsoidickou výšku bodu.'; return; }
      const mm = j.muzeMerit(Date.now());
      if (!mm.ok || !j.zacniPrumer(Date.now(), { ucel: 'znamy' })) { $('znChyba').textContent = mm.duvod || 'Měření nejde spustit.'; znamy = null; }
    });
    $('znPoslat').addEventListener('click', async function () {
      const z = j.aktualni();
      if (!oprava || !z || !znamy) return;
      const info = { znamyBod: { oznaceni: znamy.oznaceni, sirka: znamy.sirka, delka: znamy.delka, vyska: znamy.vyska, oprava: oprava.velikost },
        vyskaAnteny: typeof z.vyskaAnteny === 'number' ? z.vyskaAnteny : undefined, popis: z.popis || '' };
      if ($('znPrepocet').checked) info.navazat = { zakladna: z.id, e: oprava.enu.e, n: oprava.enu.n, u: oprava.enu.u };
      j.ocekavej(oprava.nova, 'znamy_bod', info, null);
      try { await app.posli(Z.prikazyPevna(oprava.nova)); odeslano = Date.now(); $('dlgZnamy').close(); }
      catch (e) { j.zrusOcekavani(); $('znChyba').textContent = e.message; }
    });
    const zavri = function () { if (j.prumer && j.prumer.ucel === 'znamy') j.zahodPrumer(); };
    $('znZavrit').addEventListener('click', function () { zavri(); $('dlgZnamy').close(); });
    $('dlgZnamy').addEventListener('cancel', zavri);
  });
})();
