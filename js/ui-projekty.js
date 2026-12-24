// Projekty: prepinani, zalozeni, prejmenovani a import ze zalohy (ZIP z exportu nebo samotny zaloha.json).
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;
  const souhrny = {};     // id projektu -> { bodu, zakladen, uchovani } pro projekty, ktere nejsou otevrene

  function dny(n) { return n + (n === 1 ? ' den' : n < 5 ? ' dny' : ' dní'); }

  function popis(s) {
    if (!s) return 'načítám…';
    let t = 'bodů ' + s.bodu + ', základen ' + s.zakladen;
    if (!s.uchovani.prazdno) t += ' · poslední měření ' + app.cas(s.uchovani.posledni) + ' · ' + (s.uchovani.vyprselo ? 'doba uchování uplynula, otevři ho a rozhodni' : 'zůstane ještě ' + dny(s.uchovani.zbyvaDni));
    return t;
  }

  function kresli() {
    const j = app.jadro, ul = $('projSeznam');
    ul.textContent = '';
    app.projekty.seznam.forEach(function (p) {
      const ja = p.id === app.projekt.id, li = app.prvek('li');
      const s = ja ? { bodu: j.body.length, zakladen: j.zakladny.length, uchovani: j.uchovani(Date.now()) } : souhrny[p.id];
      li.append(app.prvek('div', 'id', p.nazev + (ja ? ' · otevřený' : '')), app.prvek('div', 'radek2', popis(s)));
      if (!ja) {
        const t = app.prvek('button', 'tl', 'Otevřít');
        t.addEventListener('click', async function () { await app.projekty.nastavAktualni(p.id); location.reload(); });
        li.append(t);
      }
      ul.append(li);
    });
  }

  // Spocita souhrn projektu, ktery neni otevreny (otevre jeho databazi jen na cteni stavu).
  async function nactiSouhrn(p) {
    const s = new R.sklad.Sklad(p.db);
    try {
      await s.otevri();
      const stav = await s.nacti(), j = new R.jadro.Jadro(stav);
      souhrny[p.id] = { bodu: j.body.length, zakladen: j.zakladny.length, uchovani: j.uchovani(Date.now()) };
    } catch (e) { souhrny[p.id] = { bodu: 0, zakladen: 0, uchovani: { prazdno: true } }; }
    s.zavri();
  }

  async function nactiSouhrny() {
    for (const p of app.projekty.seznam) if (p.id !== app.projekt.id) await nactiSouhrn(p);
    kresli();
  }

  // Zalozi novy projekt ze zalohy. Do otevreneho projektu nic nepridava.
  async function importuj(soubor) {
    const data = new Uint8Array(await soubor.arrayBuffer());
    let text, polozky = [];
    if (data.length > 3 && data[0] === 0x50 && data[1] === 0x4b) {
      polozky = await R.exp.ctiZip(data);
      const z = polozky.find(function (x) { return x.nazev === 'zaloha.json'; });
      if (!z) throw new Error('V ZIPu není soubor zaloha.json. Importovat jde jen ZIP vytvořený tlačítkem „Stáhnout ZIP“ v této aplikaci (od verze s projekty).');
      text = new TextDecoder().decode(z.data);
    } else text = new TextDecoder().decode(data);
    const zal = R.exp.ctiZalohu(text);
    const obsazeno = app.projekty.seznam.some(function (x) { return x.nazev === zal.projekt; });
    const p = await app.projekty.zaloz(obsazeno ? zal.projekt.slice(0, 51) + ' (import)' : zal.projekt);
    const s = new R.sklad.Sklad(p.db);
    await s.otevri();
    zal.stav.meta.odklad = new Date().toISOString();      // lhuta 7 dni bezi od importu, ne od puvodniho mereni
    for (const z of zal.stav.zakladny) await s.uloz('zakladny', z);
    for (const b of zal.stav.body) await s.uloz('body', b);
    for (const m of zal.stav.mereni) await s.uloz('mereni', m);
    for (const u of zal.stav.utvary || []) await s.uloz('utvary', u);
    for (const t of zal.stav.trasy || []) await s.uloz('trasy', t);
    for (const c of zal.stav.cile || []) await s.uloz('cile', c);
    await s.uloz('meta', zal.stav.meta);
    let fotek = 0, chybi = 0;
    for (const f of zal.fotky) {
      const x = polozky.find(function (q) { return q.nazev === f.soubor; });
      if (!x) { chybi++; continue; }
      await s.pridejFotku(f.bod, new Blob([x.data], { type: 'image/jpeg' }), f.cas || undefined);
      fotek++;
    }
    s.zavri();
    await nactiSouhrn(p);
    return { projekt: p, bodu: zal.stav.body.length, mereni: zal.stav.mereni.length, zakladen: zal.stav.zakladny.length, fotek: fotek, chybi: chybi,
             dalsi: (zal.stav.utvary || []).length + (zal.stav.trasy || []).length + (zal.stav.cile || []).length };
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    if (!app.ukladaSe) { $('projHlaska').textContent = 'Úložiště není dostupné, projekty nejdou použít.'; return; }
    $('projNazev').value = app.projekt.nazev;
    app.poZmene.push(kresli);
    app.priOkne.oknoVice = kresli;
    nactiSouhrny().then(function () {
      const jine = app.projekty.seznam.filter(function (p) { return souhrny[p.id] && souhrny[p.id].uchovani.vyprselo; });
      if (jine.length) $('projHlaska').textContent = 'Uplynula doba uchování u projektu: ' + jine.map(function (p) { return p.nazev; }).join(', ') + '. Otevři ho a rozhodni, co s daty.';
    });

    $('projPrejmenovat').addEventListener('click', async function () {
      if (await app.projekty.prejmenuj(app.projekt.id, $('projNazev').value)) {
        $('projektNazev').textContent = app.projekt.nazev; document.title = 'Zaměřeno – ' + app.projekt.nazev;
        $('projHlaska').textContent = 'Přejmenováno.'; app.zmena();
      } else { $('projNazev').value = app.projekt.nazev; $('projHlaska').textContent = 'Název nesmí být prázdný.'; }
    });
    $('projZalozit').addEventListener('click', async function () {
      const p = await app.projekty.zaloz($('projNovy').value);
      // novy projekt prevezme kody a nastaveni mereni z otevreneho; body ani zakladny ne
      try {
        const s = new R.sklad.Sklad(p.db), j = app.jadro, prazdny = new R.jadro.Jadro({});
        await s.otevri();
        await s.uloz('meta', Object.assign({}, prazdny.meta, { kody: JSON.parse(JSON.stringify(j.kody())), nastaveni: j.nastaveni(), trasa: j.nastaveniTrasy(), vytyceni: j.nastaveniVytyceni() }));
        s.zavri();
      } catch (e) { /* bez prevzeti zacne projekt s vychozimi kody */ }
      await app.projekty.nastavAktualni(p.id);
      location.reload();
    });
    $('projImport').addEventListener('change', async function () {
      const f = this.files[0];
      if (!f) return;
      $('projHlaska').textContent = 'Importuji…';
      try {
        const v = await importuj(f);
        $('projHlaska').textContent = 'Importován projekt „' + v.projekt.nazev + '“: bodů ' + v.bodu + ', měření ' + v.mereni + ', základen ' + v.zakladen + (v.dalsi ? ', linií, ploch, tras a cílů ' + v.dalsi : '') + ', fotek ' + v.fotek +
          (v.chybi ? ' (chybí ' + v.chybi + ' fotek, které v ZIPu nebyly)' : '') + '. Otevřeš ho v seznamu výše.';
        kresli();
      } catch (e) { $('projHlaska').textContent = 'Import se nepovedl: ' + e.message; }
      this.value = '';
    });
  });
})();
