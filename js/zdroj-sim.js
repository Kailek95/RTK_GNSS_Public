// Simulovany rover: vyrabi stejne vety, jake posila skutecny rover pres Bluetooth.
// vety(t) je cista funkce casu od startu v ms, aby sla testovat v Node.
(function (root) {
  'use strict';
  const nmea = (typeof require !== 'undefined') ? require('./nmea.js') : root.RTK.nmea;

  const ZAKLADNA_A = [4002015.8373, 1193753.6564, 4805009.7151];
  const ZAKLADNA_B = [4002020.8373, 1193753.6564, 4805009.7151];   // o 5 m jinde
  const SCENARE = {
    'fix': 'Stálý RTK fix',
    'nabeh': 'Náběh: bez korekcí → float → fix',
    'vypadek': 'Výpadky fixu (12 s fix, 8 s float)',
    'chuze': 'Chůze 0,5 m/s na sever',
    'zakladna-nova': 'Základna se po 30 s přesune o 5 m',
    'zakladna-znama': 'Základna se střídá mezi dvěma místy po 30 s',
    'zakladna-chveni': 'Poloha základny kolísá o 1 cm (nemá vyvolat výzvu)'
  };

  function minuty(stupne, mist) {      // 49.195123 -> "4911.7073800"
    const d = Math.floor(stupne), m = (stupne - d) * 60;
    return String(d).padStart(mist, '0') + m.toFixed(7).padStart(10, '0');
  }

  function ZdrojSim(scenar) {
    this.scenar = SCENARE[scenar] ? scenar : 'fix';
    this.casovac = null;
    this.t = 0;
    this.posledniZakladna = -1e9;
    this.sum = 12345;
    this.pevna = null;        // poloha zadana prikazem (po restartu modulu)
    this.cekajici = null;     // zadano, ale jeste neulozeno restartem
    this.restart = -1;        // cas, kdy zacne platit
    this.tTed = 0;
  }

  ZdrojSim.prototype.nahoda = function () {   // opakovatelna nahoda -1..1
    this.sum = (Math.imul(this.sum, 1103515245) + 12345) & 0x7fffffff;
    return this.sum / 0x3fffffff - 1;
  };

  ZdrojSim.prototype.vety = function (t) {
    const s = this.scenar, sek = t / 1000, ven = [];
    this.tTed = t;
    if (this.restart >= 0 && t >= this.restart) { this.pevna = this.cekajici; this.cekajici = null; this.restart = -1; }
    let kvalita = 4;
    if (s === 'nabeh') kvalita = sek < 8 ? 1 : sek < 20 ? 5 : 4;
    if (s === 'vypadek') kvalita = (sek % 20) < 12 ? 4 : 5;
    const sum = kvalita === 4 ? 0.004 : kvalita === 5 ? 0.15 : 1.5;   // metry
    let lat = 49.1951234, lon = 16.6079876;
    if (s === 'chuze') lat += sek * 0.5 / 111200;
    lat += this.nahoda() * sum / 111200;
    lon += this.nahoda() * sum / 72900;
    const vyska = 287.42 + this.nahoda() * sum * 1.5;
    const hh = Math.floor(sek / 3600) % 24, mm = Math.floor(sek / 60) % 60, ss = (sek % 60);
    const cas = String(hh).padStart(2, '0') + String(mm).padStart(2, '0') + ss.toFixed(2).padStart(5, '0');
    ven.push(nmea.sestav(['GNGGA', cas, minuty(lat, 2), 'N', minuty(lon, 3), 'E', kvalita,
      kvalita === 4 ? 31 : kvalita === 5 ? 19 : 12, kvalita === 4 ? '0.6' : '0.9', vyska.toFixed(2), 'M', '44.30', 'M',
      kvalita === 1 ? '' : (kvalita === 4 ? '0.8' : '1.6'), kvalita === 1 ? '' : '0000'].join(',')));
    if (kvalita !== 1 && t - this.posledniZakladna >= 5000) {     // bez korekci rover polohu zakladny nezna
      this.posledniZakladna = t;
      let b = ZAKLADNA_A.slice();
      if (s === 'zakladna-nova' && sek >= 30) b = ZAKLADNA_B.slice();
      if (s === 'zakladna-znama' && Math.floor(sek / 30) % 2 === 1) b = ZAKLADNA_B.slice();
      if (s === 'zakladna-chveni') b[0] += this.nahoda() * 0.005;
      if (this.pevna) b = this.pevna.slice();
      ven.push(nmea.sestav('PBASE,' + b.map(function (v) { return v.toFixed(4); }).join(',')));
    }
    return ven;
  };

  // naText(text) dostava kousky textu stejne jako z Bluetooth.
  ZdrojSim.prototype.start = function (naText) {
    const ja = this, zacatek = Date.now();
    this.stop();
    this.casovac = setInterval(function () {
      naText(ja.vety(Date.now() - zacatek).join('\r\n') + '\r\n');
    }, 200);
  };
  ZdrojSim.prototype.stop = function () { if (this.casovac) clearInterval(this.casovac); this.casovac = null; };
  // Simulovana zakladna rozumi prikazum pro pevnou polohu a nove zprumerovani; zmena plati 3 s po restartu.
  ZdrojSim.prototype.posli = function (radek) {
    const p = radek.trim().split('*')[0].split(',');
    if (p[0] === '$PQTMCFGSVIN' && p[1] === 'W' && p[2] === '2') this.cekajici = [Number(p[5]), Number(p[6]), Number(p[7])];
    if (p[0] === '$PQTMCFGSVIN' && p[1] === 'W' && p[2] === '1')
      this.cekajici = [ZAKLADNA_A[0] + this.nahoda() * 0.6, ZAKLADNA_A[1] + this.nahoda() * 0.6, ZAKLADNA_A[2] + this.nahoda() * 0.6];
    if (p[0] === '$PQTMSRR' && this.cekajici) this.restart = this.tTed + 3000;
    return Promise.resolve();
  };

  const api = { ZdrojSim: ZdrojSim, SCENARE: SCENARE };
  root.RTK = root.RTK || {};
  root.RTK.sim = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
