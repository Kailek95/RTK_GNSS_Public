// Export: CSV, GeoJSON, GPX a ZIP s fotkami, liniemi, plochami, trasami, vytycenim a soubory poloh zakladen.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;

  function soubor(pripona) { return 'body-' + R.exp.slug(app.projekt.nazev) + '-' + datum() + '.' + pripona; }
  function datum() { const d = new Date(), p = function (v) { return String(v).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }

  async function obnovPocty() {
    if (app.ukladaSe) { app.pocetFotek = await app.sklad.pocetFotek(); app.jadro.pocetFotek = app.pocetFotek; }
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    $('expCsv').addEventListener('click', async function () {
      await obnovPocty();
      app.stahni(soubor('csv'), R.exp.csv(j, $('expHistorie').checked), 'text/csv;charset=utf-8');
      $('expHlaska').textContent = 'CSV staženo.';
    });
    $('expGeojson').addEventListener('click', async function () {
      await obnovPocty();
      app.stahni(soubor('geojson'), R.exp.geojson(j, $('expHistorie').checked), 'application/geo+json');
      $('expHlaska').textContent = 'GeoJSON stažen.';
    });
    $('expGpx').addEventListener('click', function () {
      if (!j.trasy.length) { $('expHlaska').textContent = 'Projekt nemá žádnou trasu.'; return; }
      app.stahni(soubor('gpx'), R.exp.gpx(j), 'application/gpx+xml');
      $('expHlaska').textContent = 'GPX s trasami stažen.';
    });
    // Sestavi a stahne ZIP se vsim; vrati pocet fotek. Pri chybe vyhodi vyjimku.
    app.stahniZip = async function (historie) {
      await obnovPocty();
      const kod = new TextEncoder();
      const soubory = [{ nazev: 'body.csv', data: kod.encode(R.exp.csv(j, historie)) }, { nazev: 'body.geojson', data: kod.encode(R.exp.geojson(j, historie)) }];
      if (j.utvary.length) soubory.push({ nazev: 'utvary.csv', data: kod.encode(R.exp.utvaryCsv(j)) });
      if (j.trasy.length) soubory.push({ nazev: 'trasy_vrcholy.csv', data: kod.encode(R.exp.trasyCsv(j)) }, { nazev: 'trasy.gpx', data: kod.encode(R.exp.gpx(j)) });
      if (j.cile.length || j.body.some(function (b) { return b.vytyceni; })) soubory.push({ nazev: 'vytyceni.csv', data: kod.encode(R.exp.vytyceniCsv(j)) });
      j.zakladny.forEach(function (z) {
        if (typeof z.vyskaAnteny !== 'number') return;
        soubory.push({ nazev: 'zakladny/zakladna-' + z.id + '.json', data: kod.encode(JSON.stringify(R.zakladna.soubor(z), null, 2)) });
      });
      const seznamFotek = [];
      if (app.ukladaSe) {
        const poradi = {};
        for (const f of await app.sklad.vse('fotky')) {
          poradi[f.bod] = (poradi[f.bod] || 0) + 1;
          const nazev = 'fotky/' + f.bod + '_' + poradi[f.bod] + '.jpg';
          soubory.push({ nazev: nazev, data: new Uint8Array(await f.data.arrayBuffer()) });
          seznamFotek.push({ soubor: nazev, bod: f.bod, cas: f.cas });
        }
      }
      // zaloha.json nese uplny stav projektu; podle ni jde ZIP zase naimportovat (karta Vice, Projekt)
      soubory.push({ nazev: 'zaloha.json', data: kod.encode(JSON.stringify(R.exp.zaloha(j, app.projekt.nazev, seznamFotek, Date.now()))) });
      app.stahni(soubor('zip'), new Blob([R.exp.zip(soubory)], { type: 'application/zip' }));
      return seznamFotek.length;
    };
    $('expZip').addEventListener('click', async function () {
      $('expHlaska').textContent = 'Připravuji ZIP…';
      try {
        const fotek = await app.stahniZip($('expHistorie').checked);
        $('expHlaska').textContent = 'ZIP stažen: tabulka bodů, GeoJSON, linie a plochy, trasy, vytyčení (pokud v projektu jsou), polohy základen se zadanou výškou antény, fotky (' + fotek + ') a úplná záloha pro import.';
      } catch (e) { $('expHlaska').textContent = 'Export se nepovedl: ' + e.message; }
    });

    // ---------- konec mereni a doba uchovani dat
    const smazVse = function () { return app.smazProjekt(); };
    async function zipASmazat(hlaska) {
      $(hlaska).textContent = 'Připravuji ZIP…';
      try { await app.stahniZip(true); } catch (e) { $(hlaska).textContent = 'Export se nepovedl (' + e.message + '). Data zůstávají.'; return; }
      $(hlaska).textContent = 'ZIP je ve stažených souborech. Data zatím zůstávají.';
      await app.cekej(800);
      if (window.confirm('ZIP se všemi body, historií měření a fotkami byl stažen. Zkontroluj, že je ve stažených souborech.\n\nSmazat teď projekt „' + app.projekt.nazev + '“ z tohoto zařízení? Nejde to vrátit. ZIP jde později znovu naimportovat.')) await smazVse();
    }
    $('ukoncit').addEventListener('click', function () {
      if (j.uchovani(Date.now()).prazdno) { $('ukoncitHlaska').textContent = 'Projekt je prázdný, není co exportovat. Smazat ho jde tlačítkem níž.'; return; }
      zipASmazat('ukoncitHlaska');
    });
    $('vypZip').addEventListener('click', function () { zipASmazat('vypHlaska'); });
    $('vypSmazat').addEventListener('click', function () {
      if (window.confirm('Opravdu smazat projekt „' + app.projekt.nazev + '“ bez exportu? Nejde to vrátit.')) smazVse();
    });
    $('vypOdlozit').addEventListener('click', function () { j.odlozSmazani(Date.now()); $('dlgVyprselo').close(); app.zmena(); });
    $('dlgVyprselo').addEventListener('cancel', function (e) { e.preventDefault(); });   // rozhodnuti se neda preskocit klavesou Esc

    const kresliUchovani = function () {
      const u = j.uchovani(Date.now());
      let t = 'Data projektu se z tohoto zařízení mažou 7 dní po jeho posledním měření, po upozornění při otevření.', v = '';
      if (!u.prazdno) {
        t = 'Poslední měření ' + app.cas(u.posledni) + '. ' + (u.vyprselo ? 'Doba uchování uplynula.' : 'Data zůstanou ještě ' + u.zbyvaDni + (u.zbyvaDni === 1 ? ' den' : u.zbyvaDni < 5 ? ' dny' : ' dní') + ', pak aplikace při otevření nabídne jejich smazání.');
        if (!u.vyprselo && u.zbyvaDni <= 2) v = 'Data projektu se budou mazat za ' + u.zbyvaDni + (u.zbyvaDni === 1 ? ' den' : ' dny') + '. Udělej export.';
      }
      $('uchovaniInfo').textContent = t;
      $('uchovaniVarovani').textContent = v;
      return u;
    };
    app.poZmene.push(kresliUchovani);
    const u = kresliUchovani();
    if (u.vyprselo) {
      $('vypText').textContent = 'Poslední měření bylo ' + app.cas(u.posledni) + ' v projektu „' + app.projekt.nazev + '“. Bodů: ' + j.body.length + ', základen: ' + j.zakladny.length + '.';
      $('dlgVyprselo').showModal();
    }
  });
})();
