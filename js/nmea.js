// Cteni vet z roveru: kontrolni soucet, GGA, PBASE, skladani radku z kousku textu.
// Bez zavislosti na prohlizeci, testuje se v Node (app/test/test.js).
(function (root) {
  'use strict';

  function soucet(telo) {
    let x = 0;
    for (let i = 0; i < telo.length; i++) x ^= telo.charCodeAt(i);
    return x;
  }

  function soucetOK(veta) {
    const h = veta.lastIndexOf('*');
    if (veta[0] !== '$' || h < 0 || veta.length < h + 3) return false;
    return soucet(veta.slice(1, h)) === parseInt(veta.slice(h + 1, h + 3), 16);
  }

  function sestav(telo) {
    return '$' + telo + '*' + soucet(telo).toString(16).toUpperCase().padStart(2, '0');
  }

  // ddmm.mmmm -> stupne
  function stupne(pole, polokoule) {
    if (!pole) return null;
    const tecka = pole.indexOf('.');
    const d = (tecka < 0 ? pole.length : tecka) - 2;
    const v = parseInt(pole.slice(0, d), 10) + parseFloat(pole.slice(d)) / 60;
    if (!isFinite(v)) return null;
    return (polokoule === 'S' || polokoule === 'W') ? -v : v;
  }

  function cislo(s) {
    if (s === undefined || s === '') return null;
    const v = Number(s);
    return isFinite(v) ? v : null;
  }

  // Vrati objekt podle typu vety, {typ:'CHYBA'} pri spatnem souctu, null u vet, ktere aplikace nepouziva.
  function cti(veta) {
    veta = veta.trim();
    if (!veta) return null;
    if (!soucetOK(veta)) return { typ: 'CHYBA', veta: veta };
    const p = veta.slice(1, veta.lastIndexOf('*')).split(',');
    if (p[0] === 'PBASE') {
      const x = cislo(p[1]), y = cislo(p[2]), z = cislo(p[3]);
      if (x === null || y === null || z === null) return { typ: 'CHYBA', veta: veta };
      return { typ: 'PBASE', x: x, y: y, z: z };
    }
    if (p[0].length === 5 && p[0].slice(2) === 'GGA') {
      const vyskaNm = cislo(p[9]), geoid = cislo(p[11]);
      return {
        typ: 'GGA',
        cas: p[1] || '',
        lat: stupne(p[2], p[3]),
        lon: stupne(p[4], p[5]),
        kvalita: cislo(p[6]) === null ? 0 : cislo(p[6]),
        druzice: cislo(p[7]),
        hdop: cislo(p[8]),
        vyskaNm: vyskaNm,
        geoid: geoid,
        vyskaEl: (vyskaNm !== null && geoid !== null) ? vyskaNm + geoid : null,
        stariKorekci: cislo(p[13])
      };
    }
    return null;
  }

  // Sklada radky z kousku textu (Bluetooth posila po 20 znacich).
  function Radky() { this.zbytek = ''; }
  Radky.prototype.pridej = function (text) {
    this.zbytek += text;
    const hotove = [];
    let i;
    while ((i = this.zbytek.indexOf('\n')) >= 0) {
      const r = this.zbytek.slice(0, i).trim();
      this.zbytek = this.zbytek.slice(i + 1);
      if (r) hotove.push(r);
    }
    if (this.zbytek.length > 400) this.zbytek = '';   // smeti bez konce radku
    return hotove;
  };

  const api = { soucet: soucet, soucetOK: soucetOK, sestav: sestav, cti: cti, Radky: Radky };
  root.RTK = root.RTK || {};
  root.RTK.nmea = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
