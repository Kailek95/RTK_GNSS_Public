// Vypocty kolem polohy zakladny: soubor polohy, prikazy pro modul, oprava podle znameho bodu.
// Format souboru polohy: { id, znacka [X,Y,Z ECEF], vyska_anteny, sirka, delka, vyska, zpusob, znamy_bod, cas, popis }.
(function (root) {
  'use strict';
  const uzel = typeof require !== 'undefined';
  const geo = uzel ? require('./geo.js') : root.RTK.geo;
  const nmea = uzel ? require('./nmea.js') : root.RTK.nmea;

  function c4(v) { return Math.round(v * 1e4) / 1e4; }

  // Objekt pro soubor zakladna-B2.json. Zakladna musi mit zadanou vysku anteny (muze byt 0).
  function soubor(z) {
    if (typeof z.vyskaAnteny !== 'number' || !isFinite(z.vyskaAnteny)) throw new Error('Nejdřív zadej výšku antény nad značkou.');
    const zn = geo.posunSvisle(z, -z.vyskaAnteny), g = geo.ecefNaGeo(zn.x, zn.y, zn.z);
    return {
      id: z.id, znacka: [c4(zn.x), c4(zn.y), c4(zn.z)], vyska_anteny: z.vyskaAnteny,
      sirka: Math.round(g.lat * 1e8) / 1e8, delka: Math.round(g.lon * 1e8) / 1e8, vyska: Math.round(g.h * 1e3) / 1e3,
      zpusob: z.zpusob === 'vysilana' ? 'zprumerovani' : z.zpusob, znamy_bod: z.znamyBod || null,
      cas: z.zalozena, popis: z.popis || ''
    };
  }

  // Soubor polohy ze zamereneho bodu (znacka = bod na zemi). Slouzi pro presun zakladny na predem zamerene misto.
  function souborZBodu(bod, opravene, cas) {
    const e = geo.geoNaEcef(opravene.sirka, opravene.delka, opravene.vyskaEl);
    return {
      id: null, znacka: [c4(e.x), c4(e.y), c4(e.z)], vyska_anteny: 0,
      sirka: Math.round(opravene.sirka * 1e8) / 1e8, delka: Math.round(opravene.delka * 1e8) / 1e8, vyska: Math.round(opravene.vyskaEl * 1e3) / 1e3,
      zpusob: 'bod', znamy_bod: null, cas: cas, popis: 'Stanoviště zaměřené jako ' + bod.id + ': ' + bod.popisek, ramec: opravene.ramec
    };
  }

  // Nacte a zkontroluje text souboru. Pri chybe vyhodi Error s ceskou zpravou.
  function ctiSoubor(text) {
    let s;
    try { s = JSON.parse(text); } catch (e) { throw new Error('Soubor není platný JSON.'); }
    if (!s || !Array.isArray(s.znacka) || s.znacka.length !== 3 || !s.znacka.every(function (v) { return typeof v === 'number' && isFinite(v); }))
      throw new Error('V souboru chybí poloha značky (pole „znacka“ se třemi čísly).');
    const r = Math.hypot(s.znacka[0], s.znacka[1], s.znacka[2]);
    if (r < 6.3e6 || r > 6.4e6) throw new Error('Poloha značky v souboru neleží na povrchu Země.');
    return s;
  }

  // Poloha anteny, ktera se posle zakladne: znacka posunuta o aktualni vysku anteny.
  function antena(s, vyskaAnteny) {
    return geo.posunSvisle({ x: s.znacka[0], y: s.znacka[1], z: s.znacka[2] }, vyskaAnteny);
  }

  function prikazyPevna(p) {
    return [nmea.sestav('PQTMCFGSVIN,W,2,0,0,' + p.x.toFixed(4) + ',' + p.y.toFixed(4) + ',' + p.z.toFixed(4)), '$PQTMSAVEPAR*5A', '$PQTMSRR*4B'];
  }
  function prikazyZprumerovani() {
    return ['$PQTMCFGSVIN,W,1,300,15.0,0,0,0*0B', '$PQTMSAVEPAR*5A', '$PQTMSRR*4B'];
  }

  // Oprava zakladny podle znameho bodu.
  // znamy {sirka, delka, vyska} v ETRS89 (elipsoidicka vyska), zmereno {sirka, delka, vyskaEl} = rover na znacce, zakladna {x,y,z}.
  function opravaZnamyBod(znamy, zmereno, zakladna) {
    const a = geo.geoNaEcef(zmereno.sirka, zmereno.delka, zmereno.vyskaEl), b = geo.geoNaEcef(znamy.sirka, znamy.delka, znamy.vyska);
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, enu = geo.ecefNaEnu(a, b);
    return { enu: enu, velikost: Math.hypot(d.x, d.y, d.z), vodorovne: Math.hypot(enu.e, enu.n),
             nova: { x: zakladna.x + d.x, y: zakladna.y + d.y, z: zakladna.z + d.z } };
  }

  // Adresa dotazu do Databaze bodovych poli CUZK (WFS). Okno je v S-JTSK (EPSG:5514: x = -Y, y = -X).
  function adresaBodovychPoli(sirka, delka, polomer) {
    const s = geo.sjtskPriblizne(sirka, delka), r = polomer + 400;      // rezerva na nepresnost prevodu
    return 'https://ags.cuzk.gov.cz/arcgis/services/BodovaPole/MapServer/WFSServer?service=WFS&version=2.0.0&request=GetFeature' +
      '&typeNames=' + encodeURIComponent('bp:ZhB_určený_v_ETRS89') +
      '&bbox=' + [-(s.y + r), -(s.x + r), -(s.y - r), -(s.x - r)].map(function (v) { return v.toFixed(0); }).join(',') +
      '&outputFormat=GEOJSON';
  }

  // Z odpovedi sluzby vybere body do vzdalenosti polomer od zakladny, serazene od nejblizsiho.
  function bodyZOdpovedi(json, zakladna, polomer) {
    const ven = [];
    ((json && json.features) || []).forEach(function (f) {
      const p = f.properties || {}, b = Number(p.B), l = Number(p.L), h = Number(p.HEL);
      if (!isFinite(b) || !isFinite(l) || !isFinite(h) || b === 0) return;
      const d = geo.vzdalenost(zakladna, geo.geoNaEcef(b, l, h));
      if (d <= polomer) ven.push({ oznaceni: 'ZhB ' + String(p.CISLO).trim() + ' (' + String(p.ZTLTL || '').trim() + ')', sirka: b, delka: l, vyska: h,
        katastr: String(p.NAZEV_KU || '').trim(), udaje: p.GEODETICKE_UDAJE || '', vzdalenost: d });
    });
    return ven.sort(function (a, b) { return a.vzdalenost - b.vzdalenost; });
  }

  const api = { soubor: soubor, souborZBodu: souborZBodu, ctiSoubor: ctiSoubor, antena: antena, prikazyPevna: prikazyPevna,
    prikazyZprumerovani: prikazyZprumerovani, opravaZnamyBod: opravaZnamyBod, adresaBodovychPoli: adresaBodovychPoli, bodyZOdpovedi: bodyZOdpovedi };
  root.RTK = root.RTK || {};
  root.RTK.zakladna = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
