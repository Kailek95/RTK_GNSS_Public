// Cteni vet z roveru: kontrolni soucet, GGA, PBASE, odhad presnosti (PQTMEPE nebo GST),
// souhrn druzic PSATS a seznam druzic PSKY, skladani radku z kousku textu.
// Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const SYSTEMY = ['G', 'R', 'E', 'C', 'J'];     // poradi ve vete $PSATS
  const NAZVY_SYSTEMU = { G: 'GPS', R: 'GLO', E: 'GAL', C: 'BDS', J: 'QZS' };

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
    // Odhad chyby polohy z modulu: $PQTMEPE,<verze>,<sever>,<vychod>,<dolu>,<2D>,<3D> v metrech.
    if (p[0] === 'PQTMEPE') {
      const n = cislo(p[2]), e = cislo(p[3]), d = cislo(p[4]);
      let h = cislo(p[5]);
      if (h === null && n !== null && e !== null) h = Math.hypot(n, e);
      if (h === null || d === null) return null;
      return { typ: 'EPE', zdroj: 'EPE', h: h, v: Math.abs(d), sever: n, vychod: e };
    }
    // Nahrada za PQTMEPE: $GNGST,<cas>,<rms>,<hl. poloosa>,<vedl. poloosa>,<smer>,<sirka>,<delka>,<vyska> (smerodatne odchylky v metrech).
    if (p[0].length === 5 && p[0].slice(2) === 'GST') {
      const a = cislo(p[6]), b = cislo(p[7]), v = cislo(p[8]);
      if (a === null || b === null || v === null) return null;
      return { typ: 'EPE', zdroj: 'GST', h: Math.hypot(a, b), v: v, sever: a, vychod: b };
    }
    // Souhrn druzic z roveru: $PSATS,<pdop>,<hdop>,<vdop>, pak pouzite a viditelne pro GPS, GLONASS, Galileo, BeiDou, QZSS.
    if (p[0] === 'PSATS') {
      const sys = {};
      let u = 0, v = 0;
      SYSTEMY.forEach(function (s, i) {
        const a = cislo(p[4 + 2 * i]) || 0, b = cislo(p[5 + 2 * i]) || 0;
        sys[s] = { pouzitych: a, viditelnych: b };
        u += a; v += b;
      });
      return { typ: 'SATS', pdop: cislo(p[1]), hdop: cislo(p[2]), vdop: cislo(p[3]), systemy: sys, pouzitych: u, viditelnych: v };
    }
    // Obloha z roveru: $PSKY,<vet>,<poradi>, pak sestice <system>,<cislo>,<vyska>,<azimut>,<odstup signalu>,<pouzita>.
    if (p[0] === 'PSKY') {
      const n = cislo(p[1]), i = cislo(p[2]), d = [];
      if (n === null || i === null || i < 1 || i > n) return { typ: 'CHYBA', veta: veta };
      for (let k = 3; k + 5 < p.length && p[k]; k += 6)
        d.push({ s: p[k], prn: cislo(p[k + 1]), el: cislo(p[k + 2]), az: cislo(p[k + 3]), snr: cislo(p[k + 4]), u: p[k + 5] === '1' });
      return { typ: 'SKY', n: n, i: i, druzice: d };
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

  const api = { SYSTEMY: SYSTEMY, NAZVY_SYSTEMU: NAZVY_SYSTEMU, soucet: soucet, soucetOK: soucetOK, sestav: sestav, cti: cti, Radky: Radky };
  root.RTK = root.RTK || {};
  root.RTK.nmea = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
