// Prevody souradnic na elipsoidu WGS84/GRS80 (pro nase ucely shodne).
(function (root) {
  'use strict';
  const A = 6378137.0, F = 1 / 298.257223563, E2 = F * (2 - F), RAD = Math.PI / 180;

  // stupne, stupne, elipsoidicka vyska v metrech -> ECEF v metrech
  function geoNaEcef(lat, lon, h) {
    const f = lat * RAD, l = lon * RAD, s = Math.sin(f), c = Math.cos(f);
    const N = A / Math.sqrt(1 - E2 * s * s);
    return { x: (N + h) * c * Math.cos(l), y: (N + h) * c * Math.sin(l), z: (N * (1 - E2) + h) * s };
  }

  function ecefNaGeo(x, y, z) {
    const p = Math.hypot(x, y), lon = Math.atan2(y, x);
    let lat = Math.atan2(z, p * (1 - E2)), h = 0;
    for (let i = 0; i < 8; i++) {
      const s = Math.sin(lat), N = A / Math.sqrt(1 - E2 * s * s);
      h = p / Math.cos(lat) - N;
      lat = Math.atan2(z, p * (1 - E2 * N / (N + h)));
    }
    return { lat: lat / RAD, lon: lon / RAD, h: h };
  }

  function vzdalenost(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

  // Kolik metru je jeden stupen sirky a delky v dane sirce.
  function metryNaStupen(lat) {
    const s = Math.sin(lat * RAD), w = 1 - E2 * s * s;
    return { sever: A * (1 - E2) / Math.pow(w, 1.5) * RAD, vychod: A / Math.sqrt(w) * Math.cos(lat * RAD) * RAD };
  }

  // Jednotkove vektory vychod, sever, nahoru v ECEF pro dane misto.
  function osy(lat, lon) {
    const f = lat * RAD, l = lon * RAD, sf = Math.sin(f), cf = Math.cos(f), sl = Math.sin(l), cl = Math.cos(l);
    return { e: [-sl, cl, 0], n: [-sf * cl, -sf * sl, cf], u: [cf * cl, cf * sl, sf] };
  }

  // Rozdil dvou poloh ECEF (b - a) vyjadreny jako vychod, sever, nahoru v metrech v miste a.
  function ecefNaEnu(a, b) {
    const g = ecefNaGeo(a.x, a.y, a.z), o = osy(g.lat, g.lon), d = [b.x - a.x, b.y - a.y, b.z - a.z];
    const s = function (v) { return v[0] * d[0] + v[1] * d[1] + v[2] * d[2]; };
    return { e: s(o.e), n: s(o.n), u: s(o.u) };
  }

  // Posune zemepisnou polohu o metry na vychod, sever a nahoru (pro male posuny).
  function posunGeo(lat, lon, h, e, n, u) {
    const m = metryNaStupen(lat);
    return { lat: lat + n / m.sever, lon: lon + e / m.vychod, h: h + u };
  }

  // Posune polohu ECEF o h metru ve smeru svislice (kladne nahoru).
  function posunSvisle(p, h) {
    const g = ecefNaGeo(p.x, p.y, p.z), u = osy(g.lat, g.lon).u;
    return { x: p.x + u[0] * h, y: p.y + u[1] * h, z: p.z + u[2] * h };
  }

  // PRIBLIZNY prevod do S-JTSK (Krovak na Besselove elipsoidu, bez prevodu mezi systemy).
  // Chyba je v radu stovek metru. Slouzi JEN k sestaveni okna dotazu do databaze bodovych poli,
  // nikdy k vypoctu nebo exportu souradnic.
  function sjtskPriblizne(lat, lon) {
    const a = 6377397.155, e2 = 1 - Math.pow(1 - 1 / 299.1528128, 2), e = Math.sqrt(e2);
    const f0 = 49.5 * RAD, l0 = (24 + 50 / 60) * RAD, s0 = 78.5 * RAD, ad = (30 + 17 / 60 + 17.3031 / 3600) * RAD;
    const alfa = Math.sqrt(1 + e2 * Math.pow(Math.cos(f0), 4) / (1 - e2));
    const u0 = Math.asin(Math.sin(f0) / alfa);
    const g0 = Math.pow((1 + e * Math.sin(f0)) / (1 - e * Math.sin(f0)), alfa * e / 2);
    const k = Math.tan(u0 / 2 + Math.PI / 4) / Math.pow(Math.tan(f0 / 2 + Math.PI / 4), alfa) * g0;
    const n = Math.sin(s0), ro0 = 0.9999 * a * Math.sqrt(1 - e2) / (1 - e2 * Math.sin(f0) * Math.sin(f0)) / Math.tan(s0);
    const f = lat * RAD, l = lon * RAD;
    const gf = Math.pow((1 + e * Math.sin(f)) / (1 - e * Math.sin(f)), alfa * e / 2);
    const u = 2 * (Math.atan(k * Math.pow(Math.tan(f / 2 + Math.PI / 4), alfa) / gf) - Math.PI / 4);
    const dv = (l0 - l) * alfa;
    const s = Math.asin(Math.cos(ad) * Math.sin(u) + Math.sin(ad) * Math.cos(u) * Math.cos(dv));
    const d = Math.asin(Math.cos(u) * Math.sin(dv) / Math.cos(s));
    const ro = ro0 * Math.pow(Math.tan(s0 / 2 + Math.PI / 4), n) / Math.pow(Math.tan(s / 2 + Math.PI / 4), n);
    return { y: ro * Math.sin(n * d), x: ro * Math.cos(n * d) };
  }

  const api = { geoNaEcef: geoNaEcef, ecefNaGeo: ecefNaGeo, vzdalenost: vzdalenost, metryNaStupen: metryNaStupen,
    osy: osy, ecefNaEnu: ecefNaEnu, posunGeo: posunGeo, posunSvisle: posunSvisle, sjtskPriblizne: sjtskPriblizne };
  root.RTK = root.RTK || {};
  root.RTK.geo = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
