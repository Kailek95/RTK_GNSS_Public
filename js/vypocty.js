// Vypocty z poloh: vzdalenost, smer a prevyseni mezi dvema body, delka lomene cary, vymera mnohouhelniku a odhad jejich chyby.
// Pocita se v mistni rovine (vychod, sever) kolem bodu, bez prevodu do S-JTSK. Vstup: { sirka, delka, vyskaEl } v ETRS89.
// Bod spocitany z delek pasmem nemusi mit vysku (vyskaEl null): vodorovne veliciny vyjdou, prevyseni a sikma delka jsou pak null.
// Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const geo = (typeof require !== 'undefined') ? require('./geo.js') : root.RTK.geo;
  const SVETOVE = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];

  function maVysku(b) { return typeof b.vyskaEl === 'number'; }
  // nahrada = vyska pro bod, ktery vlastni nema; o par metru vedle to vodorovne vzdalenosti nezmeni
  function ecef(b, nahrada) { return geo.geoNaEcef(b.sirka, b.delka, maVysku(b) ? b.vyskaEl : nahrada || 0); }

  function azimut(e, n) {
    let a = Math.atan2(e, n) * 180 / Math.PI;
    if (a < 0) a += 360;
    return a;
  }
  function svetova(az) { return SVETOVE[Math.round(az / 45) % 8]; }

  // Od bodu a k bodu b: slozky v metrech, vodorovna a sikma vzdalenost, prevyseni (rozdil elipsoidickych vysek), sklon v procentech, azimut.
  function mezi(a, b) {
    const d = geo.ecefNaEnu(ecef(a, b.vyskaEl), ecef(b, a.vyskaEl)), vod = Math.hypot(d.e, d.n), prev = maVysku(a) && maVysku(b) ? b.vyskaEl - a.vyskaEl : null;
    return { e: d.e, n: d.n, vodorovne: vod, sikma: prev === null ? null : Math.hypot(vod, prev), prevyseni: prev,
      sklon: prev !== null && vod > 0.001 ? prev / vod * 100 : null, azimut: vod > 0 ? azimut(d.e, d.n) : 0 };
  }

  // Stred bodu, kolem ktereho se kresli mistni rovina. Vyska je prumer znamych vysek.
  function teziste(body) {
    const n = body.length, sVyskou = body.filter(maVysku), t = { sirka: 0, delka: 0, vyskaEl: 0 };
    body.forEach(function (b) { t.sirka += b.sirka / n; t.delka += b.delka / n; });
    sVyskou.forEach(function (b) { t.vyskaEl += b.vyskaEl / sVyskou.length; });
    return t;
  }
  // Prumet bodu do roviny kolem jejich teziste (nebo kolem zadaneho stredu): [{ x: vychod, y: sever }] v metrech.
  function rovina(body, stred) {
    if (!body.length) return [];
    const t = stred || teziste(body), s = ecef(t);
    return body.map(function (b) { const d = geo.ecefNaEnu(s, ecef(b, t.vyskaEl)); return { x: d.e, y: d.n }; });
  }
  // Opak k rovine: zemepisna poloha bodu, ktery lezi x metru na vychod a y metru na sever od stredu.
  function zRoviny(stred, x, y) {
    const s = ecef(stred), o = geo.osy(stred.sirka, stred.delka);
    const g = geo.ecefNaGeo(s.x + o.e[0] * x + o.n[0] * y, s.y + o.e[1] * x + o.n[1] * y, s.z + o.e[2] * x + o.n[2] * y);
    return { sirka: g.lat, delka: g.lon };
  }

  // Delka lomene cary: vodorovna (soucet vodorovnych useku) a sikma (po terenu; null, kdyz nektery bod nema vysku).
  // uzavrena = pocita se i usek z posledniho bodu do prvniho.
  function delka(body, uzavrena) {
    let vod = 0, sik = 0;
    const n = body.length, useku = uzavrena && n > 2 ? n : n - 1;
    for (let i = 0; i < useku; i++) {
      const m = mezi(body[i], body[(i + 1) % n]);
      vod += m.vodorovne; sik = sik === null || m.sikma === null ? null : sik + m.sikma;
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

  // Odhad chyby delky lomene cary a vymery z chyb bodu. h = chyba polohy kazdeho bodu (m).
  // Body, ktere maji ve skupine true, muzou byt navic vsechny stejne posunute o posun metru; mezi sebou se tim nezmeni, proti ostatnim ano.
  // g = pro kazdy bod vektor, o kolik se velicina zmeni na metr jeho posunu.
  function slozChyby(g, h, skupina, posun) {
    let s = 0, x = 0, y = 0;
    g.forEach(function (v, i) { s += (v.x * v.x + v.y * v.y) * h[i] * h[i]; if (skupina[i]) { x += v.x; y += v.y; } });
    return Math.sqrt(s + (x * x + y * y) * posun * posun);
  }
  function chybaDelky(xy, h, uzavrena, skupina, posun) {
    const n = xy.length, g = xy.map(function () { return { x: 0, y: 0 }; }), useku = uzavrena && n > 2 ? n : n - 1;
    let b = 0, b2 = 0;
    for (let i = 0; i < useku; i++) {
      const k = (i + 1) % n, dx = xy[k].x - xy[i].x, dy = xy[k].y - xy[i].y, d = Math.hypot(dx, dy);
      if (d) { g[i].x -= dx / d; g[i].y -= dy / d; g[k].x += dx / d; g[k].y += dy / d; }
      // Posun napric usekem delku jen prodluzuje, o s2 / 2d. U centimetrovych chyb to nic neni, u mista z mapy uprostred rovne cary je to cela chyba.
      const s2 = h[i] * h[i] + h[k] * h[k] + (skupina[i] !== skupina[k] ? posun * posun : 0), q = Math.min(d ? s2 / (2 * d) : Infinity, Math.sqrt(s2));
      b += q; b2 += q * q;
    }
    return Math.hypot(slozChyby(g, h, skupina, posun), b, Math.sqrt(2 * b2));
  }
  function chybaVymery(xy, h, skupina, posun) {
    const n = xy.length;
    return slozChyby(xy.map(function (_, i) { const a = xy[(i + n - 1) % n], b = xy[(i + 1) % n]; return { x: (b.y - a.y) / 2, y: (a.x - b.x) / 2 }; }), h, skupina, posun);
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

  const api = { mezi: mezi, teziste: teziste, rovina: rovina, zRoviny: zRoviny, delka: delka, plocha: plocha, krizi: krizi, chybaDelky: chybaDelky, chybaVymery: chybaVymery, zlomy: zlomy, azimut: azimut, svetova: svetova };
  root.RTK = root.RTK || {};
  root.RTK.vypocty = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
