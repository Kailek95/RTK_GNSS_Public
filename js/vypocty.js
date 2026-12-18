// Vypocty z poloh: vzdalenost, smer a prevyseni mezi dvema body, delka lomene cary, vymera mnohouhelniku.
// Pocita se v mistni rovine (vychod, sever) kolem bodu, bez prevodu do S-JTSK. Vstup: { sirka, delka, vyskaEl } v ETRS89.
// Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const geo = (typeof require !== 'undefined') ? require('./geo.js') : root.RTK.geo;
  const SVETOVE = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];

  function ecef(b) { return geo.geoNaEcef(b.sirka, b.delka, b.vyskaEl); }

  function azimut(e, n) {
    let a = Math.atan2(e, n) * 180 / Math.PI;
    if (a < 0) a += 360;
    return a;
  }
  function svetova(az) { return SVETOVE[Math.round(az / 45) % 8]; }

  // Od bodu a k bodu b: slozky v metrech, vodorovna a sikma vzdalenost, prevyseni (rozdil elipsoidickych vysek), sklon v procentech, azimut.
  function mezi(a, b) {
    const d = geo.ecefNaEnu(ecef(a), ecef(b)), vod = Math.hypot(d.e, d.n), prev = b.vyskaEl - a.vyskaEl;
    return { e: d.e, n: d.n, vodorovne: vod, sikma: Math.hypot(vod, prev), prevyseni: prev,
      sklon: vod > 0.001 ? prev / vod * 100 : null, azimut: vod > 0 ? azimut(d.e, d.n) : 0 };
  }

  // Prumet bodu do roviny kolem jejich teziste: [{ x: vychod, y: sever }] v metrech.
  function rovina(body) {
    if (!body.length) return [];
    const t = { sirka: 0, delka: 0, vyskaEl: 0 }, n = body.length;
    body.forEach(function (b) { t.sirka += b.sirka / n; t.delka += b.delka / n; t.vyskaEl += b.vyskaEl / n; });
    const s = ecef(t);
    return body.map(function (b) { const d = geo.ecefNaEnu(s, ecef(b)); return { x: d.e, y: d.n }; });
  }

  // Delka lomene cary: vodorovna (soucet vodorovnych useku) a sikma (po terenu). uzavrena = pocita se i usek z posledniho bodu do prvniho.
  function delka(body, uzavrena) {
    let vod = 0, sik = 0;
    const n = body.length, useku = uzavrena && n > 2 ? n : n - 1;
    for (let i = 0; i < useku; i++) {
      const m = mezi(body[i], body[(i + 1) % n]);
      vod += m.vodorovne; sik += m.sikma;
    }
    return { vodorovna: vod, sikma: sik };
  }

  // Vymera mnohouhelniku v rovine (Gaussuv vzorec), m2.
  function plocha(xy) {
    let s = 0;
    for (let i = 0; i < xy.length; i++) { const a = xy[i], b = xy[(i + 1) % xy.length]; s += a.x * b.y - b.x * a.y; }
    return Math.abs(s) / 2;
  }

  function strana(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
  function protina(a, b, c, d) {
    const d1 = strana(c, d, a), d2 = strana(c, d, b), d3 = strana(a, b, c), d4 = strana(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  // true, kdyz se strany uzavreneho mnohouhelniku krizi (vymera pak nema smysl).
  function krizi(xy) {
    const n = xy.length;
    for (let i = 0; i < n; i++)
      for (let k = i + 2; k < n; k++) {
        if (i === 0 && k === n - 1) continue;            // sousedni strany pres zacatek
        if (protina(xy[i], xy[(i + 1) % n], xy[k], xy[(k + 1) % n])) return true;
      }
    return false;
  }

  // Vyber vrcholu lomene cary: vzdy prvni a posledni, mezi nimi ty, kde se smer proti poslednimu vybranemu useku zmeni aspon o uhel (stupne).
  function zlomy(xy, uhel) {
    const n = xy.length, ven = [];
    if (!n) return ven;
    ven.push(0);
    for (let i = 1; i < n - 1; i++) {
      const p = xy[ven[ven.length - 1]], a = xy[i], b = xy[i + 1];
      if (Math.hypot(a.x - p.x, a.y - p.y) < 0.01 || Math.hypot(b.x - a.x, b.y - a.y) < 0.01) continue;
      let zmena = Math.abs(azimut(b.x - a.x, b.y - a.y) - azimut(a.x - p.x, a.y - p.y));
      if (zmena > 180) zmena = 360 - zmena;
      if (zmena >= uhel) ven.push(i);
    }
    if (n > 1) ven.push(n - 1);
    return ven;
  }

  const api = { mezi: mezi, rovina: rovina, delka: delka, plocha: plocha, krizi: krizi, zlomy: zlomy, azimut: azimut, svetova: svetova };
  root.RTK = root.RTK || {};
  root.RTK.vypocty = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
