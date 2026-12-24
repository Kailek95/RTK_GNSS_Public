// Poloha bodu z delek odectenych z pasma. Tam, kde rover nema fix (pod stromem, u zdi), se na volnem miste zameri pomocne body
// a vzdalenosti od nich k bodu se zmeri pasmem a zadaji rucne.
// Pocita se v mistni rovine: x = vychod, y = sever, v metrech. Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const PASMO = 0.01;          // m: stredni chyba jedne delky odectene z pasma, do PASMO_OD
  const PASMO_OD = 10;         // m: delsi pasmo se prohyba, chyba roste o PASMO_NA_M na kazdy dalsi metr
  const PASMO_NA_M = 0.001;
  const MIN_BOD = 0.015;       // m: chyba pomocneho bodu v jedne ose; mensi se nepocita ani pri lepsim odhadu z roveru (vytycka nestoji presne svisle)
  const OKEM = 0.01;           // m: chyba zarazeni bodu do primky okem nebo podle provazku
  const PRAH_NESHODA = 0.08;   // m: kdyz se delky rozchazeji vic, je v nektere nejspis omyl
  const PRAH_OMYL = 0.30;      // m: kdyz by se ani takhle velky omyl v delce neprojevil, delku ostatni nehlidaji
  const MIN_UHEL = 30;         // stupne: pod mensim uhlem se delky protinaji nejiste
  const PRIMKA_UHEL = 5;       // stupne: pod mensim uhlem lezi bod prakticky na spojnici a z delek spocitat nejde
  const ROZSAH = [0.05, 100];  // m: pripustna delka

  function cislo(v, mist) { return v.toFixed(mist).replace('.', ','); }
  function text(v) { return v < 1 ? cislo(v * 100, v < 0.1 ? 1 : 0) + ' cm' : cislo(v, 2) + ' m'; }     // 2,1 cm; 45 cm; 1,20 m
  function ne(duvod) { return { ok: false, duvod: duvod }; }

  // Chyba pomocneho bodu v jedne ose z odhadu vodorovne presnosti roveru (null = neznamy).
  function chybaBodu(presnostH) { return Math.max(MIN_BOD, typeof presnostH === 'number' ? presnostH / Math.SQRT2 : 0); }
  // Chyba delky d vcetne nepresnosti pomocneho bodu, od ktereho se merilo.
  function chybaDelky(d, presnostH) { return Math.hypot(PASMO + PASMO_NA_M * Math.max(0, d - PASMO_OD), chybaBodu(presnostH)); }
  // Vodorovna delka ze sikme a z rozdilu vysek obou koncu; null, kdyz je rozdil vysek vetsi nez delka.
  function vodorovna(sikma, rozdilVysek) { return Math.abs(rozdilVysek) < sikma ? Math.sqrt(sikma * sikma - rozdilVysek * rozdilVysek) : null; }
  // Polomer kmene z obvodu: delka zmerena ke kure je o nej kratsi nez delka do stredu.
  function polomer(obvod) { return obvod / (2 * Math.PI); }

  // Na kterou stranu od smeru a -> b lezi bod p: kladne = vlevo, zaporne = vpravo; velikost = vzdalenost od primky v metrech.
  function odPrimky(a, b, p) {
    const dx = b.x - a.x, dy = b.y - a.y;
    return (dx * (p.y - a.y) - dy * (p.x - a.x)) / Math.hypot(dx, dy);
  }

  // Pruseciky kruznic kolem a, b s polomery a.d, b.d: { body: [vlevo, vpravo], mezera: 0 }.
  // Kdyz se kruznice mijeji, body je prazdne, mezera rika o kolik a proc: 'kratke' = delky na sebe nedosahnou, 'dlouha' = jedna je moc dlouha.
  function pruseciky(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    if (L > a.d + b.d) { const t = a.d + (L - a.d - b.d) / 2; return { body: [], mezera: L - a.d - b.d, proc: 'kratke', stred: { x: a.x + ux * t, y: a.y + uy * t } }; }
    if (L < Math.abs(a.d - b.d)) {
      const mez = Math.abs(a.d - b.d) - L, t = a.d > b.d ? L + b.d + mez / 2 : -(a.d + mez / 2);
      return { body: [], mezera: mez, proc: 'dlouha', stred: { x: a.x + ux * t, y: a.y + uy * t } };
    }
    const t = (L * L + a.d * a.d - b.d * b.d) / (2 * L), h = Math.sqrt(Math.max(0, a.d * a.d - t * t));
    const bod = function (s) { return { x: a.x + ux * t - uy * h * s, y: a.y + uy * t + ux * h * s }; };
    return { body: [bod(1), bod(-1)], mezera: 0 };
  }

  // Bod, ktery nejlip vyhovuje vsem delkam (nejmensi ctverce, Levenberg-Marquardt), od pocatecniho odhadu z.
  function vyrovnej(k, z) {
    const cena = function (x, y) { let s = 0; k.forEach(function (q) { const v = (q.d - Math.hypot(x - q.x, y - q.y)) / q.s; s += v * v; }); return s; };
    let x = z.x, y = z.y, c = cena(x, y), lam = 1e-3;
    for (let i = 0; i < 200 && lam < 1e9; i++) {
      let a = 0, b = 0, e = 0, u = 0, v = 0;
      k.forEach(function (q) {
        const r = Math.hypot(x - q.x, y - q.y) || 1e-9, gx = (x - q.x) / r, gy = (y - q.y) / r, w = 1 / (q.s * q.s), o = q.d - r;
        a += w * gx * gx; b += w * gx * gy; e += w * gy * gy; u += w * gx * o; v += w * gy * o;
      });
      const t = lam * (a + e), D = (a + t) * (e + t) - b * b, px = ((e + t) * u - b * v) / D, py = ((a + t) * v - b * u) / D;
      const c2 = cena(x + px, y + py);
      if (c2 <= c) { x += px; y += py; c = c2; lam = Math.max(lam / 10, 1e-9); if (Math.hypot(px, py) < 1e-7) break; } else lam *= 10;
    }
    return { x: x, y: y };
  }

  // Zhodnoti bod p: zbytky delek (zmerena minus spoctena), neshoda, uhel protnuti a odhad chyby polohy.
  function zhodnot(k, p) {
    const n = k.length, nadbyt = n - 2;
    let a = 0, b = 0, c = 0, uhel = 0, soucet = 0;
    const g = k.map(function (q) {
      const r = Math.hypot(p.x - q.x, p.y - q.y) || 1e-9, o = { x: (p.x - q.x) / r, y: (p.y - q.y) / r, w: 1 / (q.s * q.s), v: q.d - r };
      a += o.w * o.x * o.x; b += o.w * o.x * o.y; c += o.w * o.y * o.y; soucet += o.w * o.v * o.v;
      return o;
    });
    g.forEach(function (i, x) { for (let y = x + 1; y < n; y++) uhel = Math.max(uhel, Math.asin(Math.min(1, Math.abs(i.x * g[y].y - i.y * g[y].x))) * 180 / Math.PI); });
    const D = a * c - b * b;
    const ven = { x: p.x, y: p.y, uhel: uhel, zbytky: g.map(function (o) { return o.v; }), neshoda: null, nehlidane: [], podezrela: -1,
                  presnost: Math.sqrt((a + c) / D) * (nadbyt ? Math.max(1, Math.sqrt(soucet / nadbyt)) : 1) };
    if (!nadbyt) { ven.nehlidane = k.map(function (q, i) { return i; }); return ven; }
    // Ostatni delky predpovidaji kazdou delku jinak presne: hlida[i] = stredni chyba rozdilu mezi zmerenou delkou a jeji predpovedi,
    // w[i] = kolikrat je skutecny rozdil vetsi nez tato chyba. (nadb = nadbytecnost delky 0 az 1; u nuly ji nehlida nic.)
    const w = [], hlida = g.map(function (o, i) {
      const nadb = Math.max(1e-6, 1 - o.w * (o.x * o.x * c - 2 * o.x * o.y * b + o.y * o.y * a) / D);
      w.push(Math.abs(o.v) / (k[i].s * Math.sqrt(nadb)));
      return k[i].s / Math.sqrt(nadb);
    });
    const nejlip = Math.min.apply(null, hlida), nejvic = Math.max.apply(null, w), i = w.indexOf(nejvic);
    ven.neshoda = nejvic * nejlip;                 // o kolik se s ostatnimi rozchazi nejlepe hlidana delka
    hlida.forEach(function (h, x) { if (PRAH_NESHODA * h / nejlip > PRAH_OMYL) ven.nehlidane.push(x); });
    // vinik jde urcit az ze ctyr delek; ze tri vyjdou podezrele vsechny stejne
    if (nadbyt > 1 && w.every(function (x, y) { return y === i || x < 0.8 * nejvic; })) ven.podezrela = i;
    return ven;
  }

  // Protnuti dvou az ctyr vodorovnych delek. body: [{ id, x, y, d (delka), presnost (odhad roveru nebo null) }].
  // Vrati { ok, od, k, reseni: [{ x, y, strana: 'vlevo' | 'vpravo', uhel, zbytky, neshoda, nesedi, duvodNeshody, rady, presnost, ... }] },
  // strana plati pri pohledu od bodu 'od' k bodu 'k'. Dve reseni = delky samy nerozhodnou, na ktere strane bod lezi.
  function protnuti(body) {
    const k = body.map(function (b) { return { id: b.id, x: b.x, y: b.y, d: b.d, s: chybaDelky(b.d, b.presnost) }; }), n = k.length, dvojice = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dvojice.push([k[i], k[j]]);
    const blizko = dvojice.find(function (p) { return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) < 0.1; });
    if (blizko) return ne(blizko[0].id + ' a ' + blizko[1].id + ' leží na stejném místě. Vyber pomocné body dál od sebe.');
    let kandidati = [], mimo = null;
    dvojice.forEach(function (p) {
      const s = pruseciky(p[0], p[1]);
      if (s.mezera && (!mimo || s.mezera > mimo.mezera)) mimo = { mezera: s.mezera, proc: s.proc, a: p[0], b: p[1] };
      if (s.body.length) { kandidati = kandidati.concat(s.body); return; }
      const L = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y), ox = -(p[1].y - p[0].y) / L, oy = (p[1].x - p[0].x) / L;
      kandidati.push({ x: s.stred.x + ox, y: s.stred.y + oy }, { x: s.stred.x - ox, y: s.stred.y - oy });      // na obe strany, aby vyrovnani neuvizlo na spojnici
    });
    if (n === 2 && mimo) return ne(mimo.mezera > PRAH_NESHODA ? textMimo(mimo) : NA_SPOJNICI);
    if (n > 2) {
      const ruzne = [];
      kandidati.map(function (z) { return vyrovnej(k, z); }).forEach(function (p) {
        if (!ruzne.some(function (q) { return Math.hypot(p.x - q.x, p.y - q.y) < 0.01; })) ruzne.push(p);
      });
      kandidati = ruzne;
    }
    let r = kandidati.map(function (p) { return zhodnot(k, p); });
    if (n > 2) {
      r.sort(function (a, b) { return a.neshoda - b.neshoda; });
      r = r.filter(function (x, i) { return i < 2 && x.neshoda - r[0].neshoda <= PRAH_NESHODA; });
    }
    if (r[0].uhel < PRIMKA_UHEL) return ne(NA_SPOJNICI);
    // dvojice, podle ktere se da strana popsat: obe mista maji lezet na opacnych stranach a co nejdal od jeji primky
    let nej = null;
    dvojice.forEach(function (p) {
      const a = odPrimky(p[0], p[1], r[0]), b = r[1] ? odPrimky(p[0], p[1], r[1]) : -a, m = a * b < 0 ? Math.min(Math.abs(a), Math.abs(b)) : 0;
      if (!nej || m > nej.m + 0.5) nej = { m: m, od: p[0], k: p[1] };       // prvni dvojice ma prednost, kdyz neni o hodne horsi
    });
    r.forEach(function (x) { x.odPrimky = odPrimky(nej.od, nej.k, x); });
    if (r[1]) { const prvni = r[0].odPrimky > r[1].odPrimky; r[0].strana = prvni ? 'vlevo' : 'vpravo'; r[1].strana = prvni ? 'vpravo' : 'vlevo'; }
    else r[0].strana = r[0].odPrimky > 0 ? 'vlevo' : 'vpravo';
    r.sort(function (a, b) { return a.strana < b.strana ? -1 : 1; });          // vlevo napred
    const jmena = k.map(function (q) { return q.id; });
    r.forEach(function (x) { doplnTexty(x, jmena, false, mimo && mimo.mezera > PRAH_NESHODA ? textMimo(mimo) : ''); });
    return { ok: true, reseni: r, od: nej.od.id, k: nej.k.id };
  }

  const NA_SPOJNICI = 'Bod leží skoro na spojnici pomocných bodů a protnutím délek ho spočítat nejde. Použij způsob „Na přímce“, nebo dej jeden pomocný bod víc do strany.';
  function textMimo(m) {
    const a = m.a.id, b = m.b.id, d = m.a.d > m.b.d ? m.a : m.b;
    return m.proc === 'kratke' ? 'Délky od ' + a + ' a ' + b + ' na sebe nedosáhnou, chybí ' + text(m.mezera) + '.'
      : 'Délka od ' + d.id + ' je proti délce od ' + (d === m.a ? b : a) + ' o ' + text(m.mezera) + ' moc dlouhá.';
  }

  // Doplni k reseni slovni hodnoceni: duvodNeshody (uz je potreba potvrzeni) a rady, jak mereni zlepsit.
  function doplnTexty(r, jmena, primka, mimo) {
    r.nesedi = r.neshoda !== null && r.neshoda > PRAH_NESHODA;
    r.duvodNeshody = !r.nesedi ? '' : 'Délky se rozcházejí o ' + text(r.neshoda) + '. V některé je omyl, nebo patří k jinému bodu.' +
      (r.podezrela >= 0 ? ' Nejspíš jde o délku od ' + jmena[r.podezrela] + '.' : mimo ? ' ' + mimo : '');
    r.rady = [];
    const nehl = r.nehlidane.map(function (i) { return jmena[i]; });
    if (r.nesedi) { /* nejdriv je potreba najit omyl */ }
    else if (primka && nehl.length) r.rady.push('Délku od ' + nehl[0] + ' nic nehlídá, omyl v odečtení se nepozná. Pro kontrolu změř i vzdálenost od ' + jmena[jmena[0] === nehl[0] ? 1 : 0] + '.');
    else if (jmena.length === 2 && !primka) r.rady.push('Dvě délky se navzájem nehlídají, omyl v odečtení se nepozná. Pro kontrolu změř i třetí délku z jiného směru.');
    else if (nehl.length) r.rady.push((nehl.length > 1 ? 'Délky od ' + nehl.join(' a ') : 'Délku od ' + nehl[0]) + ' ostatní skoro nehlídají, omyl se nemusí poznat. Odečti ' + (nehl.length > 1 ? 'je' : 'ji') + ' raději dvakrát.');
    if (r.uhel !== null && r.uhel < MIN_UHEL) r.rady.push('Délky se protínají pod malým úhlem (' + Math.round(r.uhel) + '°), poloha je nejistá. Dej jeden pomocný bod víc do strany.');
  }

  // Bod na primce dvou pomocnych bodu a, b ({ id, x, y, d: delka nebo null, presnost }).
  // kde = 'mezi' | 'za_druhym' (za b pri pohledu od a) | 'za_prvnim'. Staci jedna delka, druha slouzi jako kontrola.
  function naPrimce(a, b, kde) {
    const L = Math.hypot(b.x - a.x, b.y - a.y), t = [], id = kde === 'za_prvnim' ? [b.id, a.id] : [a.id, b.id];
    if (L < 0.5) return ne(a.id + ' a ' + b.id + ' jsou od sebe jen ' + text(L) + ', přímku neurčí. Vyber body dál od sebe.');
    if (a.d === null && b.d === null) return ne('Zadej délku aspoň od jednoho z bodů.');
    if (a.d !== null) t.push({ t: kde === 'za_prvnim' ? -a.d : a.d, s: chybaDelky(a.d, a.presnost), bod: a });
    if (b.d !== null) t.push({ t: kde === 'za_druhym' ? L + b.d : L - b.d, s: chybaDelky(b.d, b.presnost), bod: b });
    const spatne = t.find(function (x) { return kde === 'mezi' ? x.t <= 0 || x.t >= L : kde === 'za_druhym' ? x.t <= L : x.t >= 0; });
    if (spatne) return ne('Od ' + a.id + ' k ' + b.id + ' je ' + text(L) + '. ' + (kde === 'mezi' ? 'Délka od ' + spatne.bod.id + ' je větší, bod tedy mezi nimi neleží.'
      : 'Bod za ' + id[1] + ' musí být od ' + id[0] + ' dál.'));
    let v = 0, st = 0;
    t.forEach(function (x) { v += 1 / (x.s * x.s); st += x.t / (x.s * x.s); });
    st /= v;
    const f = st / L, rozdil = t.length > 1 ? Math.abs(t[0].t - t[1].t) : null;
    const podel = Math.sqrt(1 / v) * (rozdil === null ? 1 : Math.max(1, rozdil / Math.hypot(t[0].s, t[1].s)));
    const kolmo = Math.hypot(chybaBodu(a.presnost) * (1 - f), chybaBodu(b.presnost) * f, OKEM);
    const r = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, strana: null, uhel: null, zbytky: [null, null], neshoda: rozdil,
                nehlidane: t.length > 1 ? [] : [a.d !== null ? 0 : 1], podezrela: -1, presnost: Math.hypot(podel, kolmo) };
    t.forEach(function (x) { r.zbytky[x.bod === a ? 0 : 1] = x.bod === a ? Math.abs(x.t) - Math.abs(st) : Math.abs(x.t - L) - Math.abs(st - L); });
    doplnTexty(r, [a.id, b.id], true, '');
    return { ok: true, reseni: [r], od: a.id, k: b.id };
  }

  const api = { PRAH_NESHODA: PRAH_NESHODA, PRAH_OMYL: PRAH_OMYL, MIN_UHEL: MIN_UHEL, ROZSAH: ROZSAH, chybaDelky: chybaDelky, vodorovna: vodorovna, polomer: polomer,
    odPrimky: odPrimky, protnuti: protnuti, naPrimce: naPrimce, text: text };
  root.RTK = root.RTK || {};
  root.RTK.delky = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
