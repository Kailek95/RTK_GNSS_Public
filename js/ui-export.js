// Export: CSV, GeoJSON a ZIP s fotkami a soubory poloh zakladen.
(function () {
  'use strict';
  const R = window.RTK, app = R.app, $ = app.$;

  function datum() { const d = new Date(), p = function (v) { return String(v).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }

  async function obnovPocty() {
    if (app.ukladaSe) { app.pocetFotek = await app.sklad.pocetFotek(); app.jadro.pocetFotek = app.pocetFotek; }
  }

  app.zapojeni = (app.zapojeni || []).concat(function () {
    const j = app.jadro;
    $('expCsv').addEventListener('click', async function () {
      await obnovPocty();
      app.stahni('body-' + datum() + '.csv', R.exp.csv(j, $('expHistorie').checked), 'text/csv;charset=utf-8');
      $('expHlaska').textContent = 'CSV staženo.';
    });
    $('expGeojson').addEventListener('click', async function () {
      await obnovPocty();
      app.stahni('body-' + datum() + '.geojson', R.exp.geojson(j, $('expHistorie').checked), 'application/geo+json');
      $('expHlaska').textContent = 'GeoJSON stažen.';
    });
    $('expZip').addEventListener('click', async function () {
      $('expHlaska').textContent = 'Připravuji ZIP…';
      try {
        await obnovPocty();
        const kod = new TextEncoder(), hist = $('expHistorie').checked;
        const soubory = [{ nazev: 'body.csv', data: kod.encode(R.exp.csv(j, hist)) }, { nazev: 'body.geojson', data: kod.encode(R.exp.geojson(j, hist)) }];
        j.zakladny.forEach(function (z) {
          if (typeof z.vyskaAnteny !== 'number') return;
          soubory.push({ nazev: 'zakladny/zakladna-' + z.id + '.json', data: kod.encode(JSON.stringify(R.zakladna.soubor(z), null, 2)) });
        });
        let fotek = 0;
        if (app.ukladaSe) {
          const poradi = {};
          for (const f of await app.sklad.vse('fotky')) {
            poradi[f.bod] = (poradi[f.bod] || 0) + 1;
            soubory.push({ nazev: 'fotky/' + f.bod + '_' + poradi[f.bod] + '.jpg', data: new Uint8Array(await f.data.arrayBuffer()) });
            fotek++;
          }
        }
        app.stahni('body-' + datum() + '.zip', new Blob([R.exp.zip(soubory)], { type: 'application/zip' }));
        $('expHlaska').textContent = 'ZIP stažen: tabulka bodů, GeoJSON, polohy základen se zadanou výškou antény a fotky (' + fotek + ').';
      } catch (e) { $('expHlaska').textContent = 'Export se nepovedl: ' + e.message; }
    });
  });
})();
