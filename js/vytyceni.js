// Vytyceni: odchylka roveru od cile, smer sipky, pipani podle vzdalenosti, cteni cilu z CSV.
// Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const vypocty = (typeof require !== 'undefined') ? require('./vypocty.js') : root.RTK.vypocty;

  const TERC_OD = 0.5;        // m: pod touto vzdalenosti se misto sipky ukaze terc s mrizkou
  const PIPANI_OD = 2.0;      // m: od teto vzdalenosti se pipa
  const TOLERANCE = 0.02;     // m: vychozi vodorovna tolerance vytyceni
  const POHYB_MIN = 0.5;      // m: nejmensi posun, ze ktereho se pocita smer pohybu

  // Kolik zbyva od roveru k cili. rover, cil: { sirka, delka, vyskaEl } (vyska cile muze chybet).
  // e, n = kolik metru jit na vychod a na sever (zaporne = zapad, jih); u = o kolik je cil vys nez rover (null bez vysky cile).
  function odchylka(rover, cil) {
    const maVysku = typeof cil.vyskaEl === 'number' && isFinite(cil.vyskaEl);
    const m = vypocty.mezi(rover, { sirka: cil.sirka, delka: cil.delka, vyskaEl: maVysku ? cil.vyskaEl : rover.vyskaEl });
    return { e: m.e, n: m.n, u: maVysku ? m.prevyseni : null, vodorovne: m.vodorovne, azimut: m.azimut };
  }

  function rezim(vodorovne) { return vodorovne < TERC_OD ? 'terc' : 'sipka'; }

  // Uhel sipky na displeji: o kolik stupnu po smeru hodin je cil od smeru, kam miri telefon (natoceni = azimut horni hrany telefonu).
  function uhelSipky(azimut, natoceni) { return ((azimut - natoceni) % 360 + 360) % 360; }

  // Smer pohybu z poslednich poloh [{ sirka, delka, vyskaEl }], nejstarsi prvni. null, kdyz se rover pohnul min nez o POHYB_MIN.
  function smerPohybu(polohy) {
    if (!polohy || polohy.length < 2) return null;
    const m = vypocty.mezi(polohy[0], polohy[polohy.length - 1]);
    return m.vodorovne >= POHYB_MIN ? m.azimut : null;
  }

  // Pipani: null = ticho (daleko), 0 = souvisly ton (v toleranci), jinak odstup pipnuti v ms (cim bliz, tim kratsi).
  function pipani(vodorovne, tolerance) {
    if (vodorovne > PIPANI_OD) return null;
    if (vodorovne <= tolerance) return 0;
    return Math.round(120 + 880 * (vodorovne - tolerance) / (PIPANI_OD - tolerance));
  }

  // Slovni rozklad: "1,24 m na sever, 0,31 m na východ".
  function rozklad(o) {
    const f = function (v) { return Math.abs(v).toFixed(2).replace('.', ',') + ' m'; };
    return f(o.n) + (o.n >= 0 ? ' na sever' : ' na jih') + ', ' + f(o.e) + (o.e >= 0 ? ' na východ' : ' na západ');
  }

  function cislo(s, carka) {
    s = String(s === undefined ? '' : s).trim().replace(/\s/g, '');
    if (!s) return null;
    if (carka) s = s.replace(',', '.');
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
  }

  function rozdel(radek, odd) {
    const ven = [];
    let p = '', uv = false;
    for (let i = 0; i < radek.length; i++) {
      const c = radek[i];
      if (uv) { if (c === '"') { if (radek[i + 1] === '"') { p += '"'; i++; } else uv = false; } else p += c; }
      else if (c === '"') uv = true;
      else if (c === odd) { ven.push(p); p = ''; }
      else p += c;
    }
    ven.push(p);
    return ven.map(function (x) { return x.trim(); });
  }

  // Cile z CSV: sloupce nazev, sirka, delka a volitelne elipsoidicka vyska a poznamka; stupne ETRS89.
  // Oddelovac strednik, tabulator nebo carka; se strednikem a tabulatorem smi byt desetinna carka.
  // Vrati { cile: [{ nazev, sirka, delka, vyska, poznamka }], chyby: [{ radek, duvod }] }.
  function ctiCsv(text) {
    const radky = String(text || '').replace(/^﻿/, '').split(/\r?\n/), cile = [], chyby = [];
    const prvni = radky.find(function (r) { return r.trim(); }) || '';
    const odd = prvni.indexOf(';') >= 0 ? ';' : prvni.indexOf('\t') >= 0 ? '\t' : ',';
    let hlavicka = true;
    radky.forEach(function (r, i) {
      if (!r.trim()) return;
      const p = rozdel(r, odd), sirka = cislo(p[1], odd !== ','), delka = cislo(p[2], odd !== ',');
      if (hlavicka) { hlavicka = false; if (sirka === null && delka === null && p.length >= 3) return; }   // prvni radek s nazvy sloupcu
      const chyba = function (d) { chyby.push({ radek: i + 1, duvod: d }); };
      if (p.length < 3) return chyba('málo sloupců (název, šířka, délka)');
      if (!p[0]) return chyba('chybí název');
      if (sirka === null || delka === null) return chyba('šířka nebo délka není číslo');
      if (Math.abs(sirka) > 1000 || Math.abs(delka) > 1000) return chyba('souřadnice vypadají jako S-JTSK; aplikace přijímá jen stupně ETRS89');
      if (Math.abs(sirka) > 90 || Math.abs(delka) > 180) return chyba('šířka nebo délka mimo rozsah');
      let vyska = null;
      if (p[3] !== undefined && p[3] !== '') {
        vyska = cislo(p[3], odd !== ',');
        if (vyska === null || Math.abs(vyska) > 10000) return chyba('výška není číslo');
      }
      cile.push({ nazev: p[0].slice(0, 60), sirka: sirka, delka: delka, vyska: vyska, poznamka: (p[4] || '').slice(0, 200) });
    });
    return { cile: cile, chyby: chyby };
  }

  const api = { odchylka: odchylka, rezim: rezim, uhelSipky: uhelSipky, smerPohybu: smerPohybu, pipani: pipani, rozklad: rozklad, ctiCsv: ctiCsv,
    TERC_OD: TERC_OD, PIPANI_OD: PIPANI_OD, TOLERANCE: TOLERANCE, POHYB_MIN: POHYB_MIN };
  root.RTK = root.RTK || {};
  root.RTK.vytyceni = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
