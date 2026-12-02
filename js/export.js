// Export bodu: CSV, GeoJSON a soubor ZIP (bez komprese). Testuje se v Node.
(function (root) {
  'use strict';

  function c(v, mist) { return (v === null || v === undefined || !isFinite(v)) ? '' : v.toFixed(mist); }

  // Jeden radek na mereni. historie = true prida i neplatna (nahrazena) mereni.
  function radky(jadro, historie) {
    const ven = [];
    jadro.body.forEach(function (b) {
      jadro.mereniBodu(b.id).slice().reverse().forEach(function (m) {
        if (!m.platne && !historie) return;
        const o = jadro.opravene(m);
        ven.push({ id: m.id, bod: b.id, zakladna: m.zakladna, popisek: b.popisek, poznamka: b.poznamka || '', platne: m.platne ? 'ano' : 'ne',
          sirka: c(o.sirka, 8), delka: c(o.delka, 8), vyska_elipsoidicka: c(o.vyskaEl, 3), vyska_nadmorska: c(o.vyskaNm, 3),
          vztazna_zakladna: o.ramec, oprava_vychod: c(o.e, 3), oprava_sever: c(o.n, 3), oprava_vyska: c(o.u, 3),
          sirka_namerena: c(m.sirka, 8), delka_namerena: c(m.delka, 8), vyska_elipsoidicka_namerena: c(m.vyskaEl, 3),
          rozptyl_polohy_cm: c(m.rozptylPoloha * 100, 1), rozptyl_vysky_cm: c(m.rozptylVyska * 100, 1), vzorku: String(m.vzorku),
          vyska_vytycky: c(m.vyskaVytycky || 0, 3), od_zakladny_m: c(m.odZakladny, 1), cas: m.cas, fotek: String((jadro.pocetFotek && jadro.pocetFotek[b.id]) || 0) });
      });
    });
    return ven;
  }

  function csvPole(v) { return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }

  // Oddelovac strednik, desetinna tecka, kodovani UTF-8 se znackou BOM (kvuli Excelu).
  function csv(jadro, historie) {
    const r = radky(jadro, historie);
    const hlava = ['id', 'bod', 'zakladna', 'popisek', 'poznamka', 'platne', 'sirka', 'delka', 'vyska_elipsoidicka', 'vyska_nadmorska',
      'vztazna_zakladna', 'oprava_vychod', 'oprava_sever', 'oprava_vyska', 'sirka_namerena', 'delka_namerena', 'vyska_elipsoidicka_namerena',
      'rozptyl_polohy_cm', 'rozptyl_vysky_cm', 'vzorku', 'vyska_vytycky', 'od_zakladny_m', 'cas', 'fotek'];
    return '﻿' + [hlava.join(';')].concat(r.map(function (x) { return hlava.map(function (h) { return csvPole(x[h]); }).join(';'); })).join('\r\n') + '\r\n';
  }

  function geojson(jadro, historie) {
    const prvky = radky(jadro, historie).map(function (x) {
      const v = Object.assign({ typ: 'mereni' }, x);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [Number(x.delka), Number(x.sirka), Number(x.vyska_elipsoidicka)] }, properties: v };
    });
    jadro.zakladny.forEach(function (z) {
      prvky.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [Number(z.delka.toFixed(8)), Number(z.sirka.toFixed(8)), Number(z.vyska.toFixed(3))] },
        properties: { typ: 'zakladna', id: z.id, zpusob: z.zpusob, popis: z.popis || '', potvrzena: z.potvrzena,
          navazana_na: z.navazani ? z.navazani.na : '', aktualni: z.id === jadro.meta.aktualniZakladna ? 'ano' : 'ne' } });
    });
    return JSON.stringify({ type: 'FeatureCollection', features: prvky }, null, 1);
  }

  // ---------- ZIP bez komprese
  let tabulka = null;
  function crc32(d) {
    if (!tabulka) {
      tabulka = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); tabulka[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < d.length; i++) c = tabulka[(c ^ d[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // soubory = [{ nazev: 'fotky/P1_1.jpg', data: Uint8Array }], vraci Uint8Array
  function zip(soubory, kdy) {
    const kod = new TextEncoder(), casti = [], adresar = [];
    const d = kdy || new Date();
    const cas = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const den = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let posun = 0;
    soubory.forEach(function (s) {
      const jm = kod.encode(s.nazev), crc = crc32(s.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, cas, true); h.setUint16(12, den, true); h.setUint32(14, crc, true);
      h.setUint32(18, s.data.length, true); h.setUint32(22, s.data.length, true); h.setUint16(26, jm.length, true); h.setUint16(28, 0, true);
      casti.push(new Uint8Array(h.buffer), jm, s.data);
      const a = new DataView(new ArrayBuffer(46));
      a.setUint32(0, 0x02014b50, true); a.setUint16(4, 20, true); a.setUint16(6, 20, true); a.setUint16(8, 0x0800, true); a.setUint16(10, 0, true);
      a.setUint16(12, cas, true); a.setUint16(14, den, true); a.setUint32(16, crc, true);
      a.setUint32(20, s.data.length, true); a.setUint32(24, s.data.length, true); a.setUint16(28, jm.length, true);
      a.setUint32(42, posun, true);
      adresar.push(new Uint8Array(a.buffer), jm);
      posun += 30 + jm.length + s.data.length;
    });
    let delkaAdr = 0;
    adresar.forEach(function (x) { delkaAdr += x.length; });
    const k = new DataView(new ArrayBuffer(22));
    k.setUint32(0, 0x06054b50, true); k.setUint16(8, soubory.length, true); k.setUint16(10, soubory.length, true);
    k.setUint32(12, delkaAdr, true); k.setUint32(16, posun, true);
    const vse = casti.concat(adresar, [new Uint8Array(k.buffer)]);
    const ven = new Uint8Array(posun + delkaAdr + 22);
    let i = 0;
    vse.forEach(function (x) { ven.set(x, i); i += x.length; });
    return ven;
  }

  const api = { radky: radky, csv: csv, geojson: geojson, zip: zip, crc32: crc32 };
  root.RTK = root.RTK || {};
  root.RTK.exp = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
