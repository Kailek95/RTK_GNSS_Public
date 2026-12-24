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
    'malo-druzic': 'Málo družic na roveru, korekce chodí (15 s fix, 15 s bez RTK, 10 s bez polohy)',
    'pod-stromem': 'Pod stromem: fix jen na chvíle (3 s fix, 7 s float)',
    'falesny-fix': 'Falešný fix: po výpadku naskočí o 30 cm vedle (8 s správně, 3 s float, 6 s vedle, 3 s float)',
    'chuze': 'Chůze 0,5 m/s na sever',
    'zakladna-nova': 'Základna se po 30 s přesune o 5 m',
    'zakladna-znama': 'Základna se střídá mezi dvěma místy po 30 s',
    'zakladna-chveni': 'Poloha základny kolísá o 1 cm (nemá vyvolat výzvu)',
    'presnost': 'Fix se slabou přesností (12 s dobrá, 8 s odhad 6 cm)',
    'pdop': 'Fix se špatným rozložením družic (PDOP 5,5)',
    'obdelnik': 'Chůze po obdélníku 20 × 10 m s výpadkem fixu',
    'k-cili': 'Chůze k cíli vzdálenému asi 6 m (vytyčení)'
  };
  const START = { lat: 49.1951234, lon: 16.6079876 }, M_LAT = 111200, M_LON = 72900;   // metry na stupen v miste simulace
  // Cil pro scenar 'k-cili': 5 m na sever a 3 m na vychod od startu; rover k nemu dojde za 20 s a zustane stat.
  const CIL = { sirka: START.lat + 5 / M_LAT, delka: START.lon + 3 / M_LON, vyska: 331.72 };
  // Druzice simulovane oblohy: [system, cislo, vyska, azimut, odstup signalu]
  const OBLOHA = [['G', 5, 62, 140, 46], ['G', 7, 35, 60, 42], ['G', 13, 48, 290, 44], ['G', 14, 22, 200, 38], ['G', 15, 8, 95, 27], ['G', 20, 71, 30, 47], ['G', 30, 28, 250, 40],
    ['R', 68, 40, 310, 41], ['R', 69, 66, 80, 45], ['R', 79, 18, 170, 33], ['R', 80, 9, 20, 25],
    ['E', 2, 55, 110, 45], ['E', 3, 30, 230, 41], ['E', 8, 75, 300, 48], ['E', 13, 15, 45, 31], ['E', 15, 44, 185, 43], ['E', 34, 6, 330, 24],
    ['C', 19, 52, 70, 44], ['C', 20, 37, 150, 42], ['C', 22, 64, 260, 46], ['C', 29, 25, 320, 37], ['C', 30, 12, 100, 29], ['C', 36, 80, 10, 48], ['C', 45, 33, 215, 40],
    ['J', 2, 12, 70, 30]];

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
    this.sum2 = 54321;        // vlastni nahoda pro vety o presnosti, aby se nezmenil prubeh poloh
    this.sek = -1;
  }
  ZdrojSim.prototype.nahoda2 = function () {   // 0..1
    this.sum2 = (Math.imul(this.sum2, 1103515245) + 12345) & 0x7fffffff;
    return this.sum2 / 0x7fffffff;
  };

  // Vety o presnosti a druzicich: jednou za sekundu $PQTMEPE a $PSATS, jednou za 5 s $PSKY.
  ZdrojSim.prototype.kvalitaVety = function (sek, kvalita, slaba, pdopSpatne, ven) {
    const ja = this, r = function (a, b) { return a + ja.nahoda2() * (b - a); };
    let h, v;
    if (kvalita === 4) { h = slaba ? r(0.055, 0.065) : r(0.010, 0.018); v = slaba ? r(0.07, 0.09) : r(0.020, 0.030); }
    else if (kvalita === 5) { h = r(0.10, 0.30); v = r(0.15, 0.40); }
    else { h = r(1.5, 3.0); v = r(2.0, 4.0); }
    const n = h * 0.75, e = Math.sqrt(h * h - n * n);
    if (kvalita > 0) ven.push(nmea.sestav('PQTMEPE,2,' + [n, e, v, h, Math.hypot(h, v)].map(function (x) { return x.toFixed(3); }).join(',')));
    const mez = kvalita === 4 ? 10 : kvalita === 5 ? 30 : kvalita === 1 && this.scenar === 'malo-druzic' ? 63 : 91;     // pouzite jsou druzice nad touto vyskou
    const sys = {};
    nmea.SYSTEMY.forEach(function (x) { sys[x] = [0, 0]; });
    OBLOHA.forEach(function (d) { sys[d[0]][1]++; if (d[2] > mez) sys[d[0]][0]++; });
    const dop = pdopSpatne ? [5.5, 3.1, 4.5] : kvalita === 4 ? [1.2, 0.6, 1.0] : kvalita === 5 ? [2.9, 1.6, 2.4] : [3.5, 2.0, 2.9];
    ven.push(nmea.sestav('PSATS,' + dop.map(function (x) { return x.toFixed(1); }).join(',') + ',' +
      nmea.SYSTEMY.map(function (x) { return sys[x][0] + ',' + sys[x][1]; }).join(',')));
    if (sek % 5 === 0) {
      const vet = Math.ceil(OBLOHA.length / 6);
      for (let i = 0; i < vet; i++)
        ven.push(nmea.sestav('PSKY,' + vet + ',' + (i + 1) + ',' + OBLOHA.slice(i * 6, i * 6 + 6).map(function (d) {
          return d.join(',') + ',' + (d[2] > mez ? 1 : 0);
        }).join(',')));
    }
  };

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
    const maloDruzic = s === 'malo-druzic';
    if (maloDruzic) kvalita = (sek % 40) < 15 ? 4 : (sek % 40) < 30 ? 1 : 0;
    if (s === 'pod-stromem') kvalita = (sek % 10) < 3 ? 4 : 5;
    // sum = velikost chveni polohy v metrech
    let lat = START.lat, lon = START.lon;
    if (s === 'falesny-fix') {                    // rover hlasi fix v 0. az 8. a v 11. az 17. s, ten druhy je o 30 cm na vychod
      const d = sek % 20;
      kvalita = d < 8 || (d >= 11 && d < 17) ? 4 : 5;
      if (d >= 11) lon += 0.30 / M_LON;
    }
    if (s === 'chuze') lat += sek * 0.5 / M_LAT;
    if (s === 'obdelnik') {                       // 1 m/s po obvodu 20 x 10 m (60 s na kolo), ve 25. az 30. s kola bez fixu
      const d = sek % 60;
      let e = 0, n = 0;
      if (d < 20) e = d; else if (d < 30) { e = 20; n = d - 20; } else if (d < 50) { e = 50 - d; n = 10; } else n = 60 - d;
      lat += n / M_LAT; lon += e / M_LON;
      if (d >= 25 && d < 30) kvalita = 5;
    }
    if (s === 'k-cili') { const k = Math.min(1, sek / 20); lat += (CIL.sirka - START.lat) * k; lon += (CIL.delka - START.lon) * k; }
    const sum = kvalita === 4 ? (s === 'pod-stromem' ? 0.012 : 0.004) : kvalita === 5 ? 0.15 : 1.5;
    lat += this.nahoda() * sum / 111200;
    lon += this.nahoda() * sum / 72900;
    const vyska = 287.42 + this.nahoda() * sum * 1.5;
    const hh = Math.floor(sek / 3600) % 24, mm = Math.floor(sek / 60) % 60, ss = (sek % 60);
    const cas = String(hh).padStart(2, '0') + String(mm).padStart(2, '0') + ss.toFixed(2).padStart(5, '0');
    if (kvalita === 0) ven.push(nmea.sestav('GNGGA,' + cas + ',,,,,0,02,,,M,,M,,'));
    else ven.push(nmea.sestav(['GNGGA', cas, minuty(lat, 2), 'N', minuty(lon, 3), 'E', kvalita,
      kvalita === 4 ? 31 : kvalita === 5 ? 19 : maloDruzic ? 5 : 12, kvalita === 4 ? '0.6' : '0.9', vyska.toFixed(2), 'M', '44.30', 'M',
      kvalita === 1 ? '' : (kvalita === 4 ? '0.8' : '1.6'), kvalita === 1 ? '' : '0000'].join(',')));
    if (Math.floor(sek) !== this.sek) {
      this.sek = Math.floor(sek);
      this.kvalitaVety(this.sek, kvalita, s === 'presnost' && (sek % 20) >= 12, s === 'pdop', ven);
    }
    if ((kvalita !== 1 || maloDruzic) && t - this.posledniZakladna >= 5000) {     // bez korekci rover polohu zakladny nezna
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

  const api = { ZdrojSim: ZdrojSim, SCENARE: SCENARE, CIL: CIL, START: START };
  root.RTK = root.RTK || {};
  root.RTK.sim = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
