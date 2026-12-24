// Kody (typy) bodu: vychozi sada, vzor popisku, kontrola hodnot poli, soubor s kody.
// Kod: { id, nazev, zkratka, barva, geometrie: 'bod' | 'linie' | 'plocha', pole: [...], vzor }
// Pole: { klic, nazev, typ: 'text' | 'cislo' | 'vyber' | 'ano_ne', jednotka, moznosti: [], povinne }
// Klice (id kodu a klic pole) se po zalozeni nemeni, takze prejmenovani nerozbije ulozena data.
// Bez zavislosti na prohlizeci, testuje se v Node.
(function (root) {
  'use strict';
  const GEOMETRIE = ['bod', 'linie', 'plocha'], TYPY = ['text', 'cislo', 'vyber', 'ano_ne'];
  const VZOR = '{nazev} {poradi}';

  function p(klic, nazev, typ, dalsi) { return Object.assign({ klic: klic, nazev: nazev, typ: typ, jednotka: '', moznosti: [], povinne: false }, dalsi || {}); }

  function vychozi() {
    return [
      { id: 'bod', nazev: 'Obecný bod', zkratka: 'B', barva: '#1F6B45', geometrie: 'bod', pole: [], vzor: '' },
      { id: 'roh', nazev: 'Roh pozemku', zkratka: 'R', barva: '#B91C1C', geometrie: 'bod', vzor: VZOR,
        pole: [p('znacka', 'Značka', 'vyber', { moznosti: ['kolík', 'mezník', 'bez značky'] })] },
      { id: 'sloup', nazev: 'Sloup', zkratka: 'Sl', barva: '#6B4E16', geometrie: 'bod', vzor: VZOR,
        pole: [p('material', 'Materiál', 'text'), p('vyska_m', 'Výška', 'cislo', { jednotka: 'm' })] },
      { id: 'strom', nazev: 'Strom', zkratka: 'St', barva: '#15803D', geometrie: 'bod', vzor: VZOR,
        pole: [p('druh', 'Druh', 'text'), p('obvod_kmene_cm', 'Obvod kmene', 'cislo', { jednotka: 'cm' }), p('vyska_m', 'Výška', 'cislo', { jednotka: 'm' })] },
      { id: 'sachta', nazev: 'Šachta, poklop', zkratka: 'Š', barva: '#475569', geometrie: 'bod', vzor: VZOR,
        pole: [p('druh', 'Druh', 'text'), p('hloubka_cm', 'Hloubka', 'cislo', { jednotka: 'cm' })] },
      { id: 'plot', nazev: 'Plot', zkratka: 'Pl', barva: '#9A3412', geometrie: 'linie', vzor: VZOR,
        pole: [p('druh', 'Druh', 'text'), p('vyska_m', 'Výška', 'cislo', { jednotka: 'm' })] },
      { id: 'vedeni', nazev: 'Kabel, potrubí', zkratka: 'K', barva: '#7C3AED', geometrie: 'linie', vzor: VZOR,
        pole: [p('druh', 'Druh', 'text'), p('hloubka_cm', 'Hloubka', 'cislo', { jednotka: 'cm' })] },
      { id: 'budova', nazev: 'Budova', zkratka: 'Bu', barva: '#0E7490', geometrie: 'plocha', vzor: VZOR, pole: [] }
    ];
  }

  // Kratky klic z nazvu: bez diakritiky, mala pismena, podtrzitka.
  function klic(nazev) {
    return String(nazev || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
  }

  // Klic, ktery v seznamu jeste neni (druh, druh_2, druh_3...).
  function volnyKlic(zaklad, obsazene) {
    zaklad = zaklad || 'pole';
    let k = zaklad, i = 2;
    while (obsazene.indexOf(k) >= 0) k = zaklad + '_' + i++;
    return k;
  }

  // Popisek podle vzoru kodu: {nazev}, {zkratka}, {poradi} a {klic pole}.
  function popisek(kod, poradi, hodnoty) {
    const h = hodnoty || {};
    return String(kod.vzor === undefined ? VZOR : kod.vzor).replace(/\{([a-z0-9_]+)\}/g, function (_, k) {
      if (k === 'nazev') return kod.nazev;
      if (k === 'zkratka') return kod.zkratka || '';
      if (k === 'poradi') return String(poradi);
      return h[k] === undefined || h[k] === null ? '' : String(h[k]);
    }).replace(/\s+/g, ' ').trim();
  }

  // Zkontroluje hodnoty poli pri ulozeni bodu. Vrati { ok, hodnoty } nebo { ok: false, duvod }.
  // puvodni = dosud ulozene hodnoty; hodnoty poli, ktera kod uz nema, se zachovaji.
  function kontrola(kod, hodnoty, puvodni) {
    const ven = Object.assign({}, puvodni || {}), h = hodnoty || {};
    for (let i = 0; i < kod.pole.length; i++) {
      const f = kod.pole[i];
      let v = h[f.klic];
      if (f.typ === 'ano_ne') {
        if (v === undefined || v === null || v === '') { if (f.povinne) return { ok: false, duvod: 'Vyplň pole „' + f.nazev + '“.' }; delete ven[f.klic]; continue; }
        ven[f.klic] = v === true || v === 'ano' || v === 'true';
        continue;
      }
      v = v === undefined || v === null ? '' : String(v).trim();
      if (!v) {
        if (f.povinne) return { ok: false, duvod: 'Vyplň pole „' + f.nazev + '“.' };
        delete ven[f.klic];
        continue;
      }
      if (f.typ === 'cislo') {
        const c = Number(v.replace(',', '.'));
        if (!isFinite(c)) return { ok: false, duvod: 'Pole „' + f.nazev + '“ musí být číslo' + (f.jednotka ? ' (' + f.jednotka + ')' : '') + '.' };
        ven[f.klic] = c;
      } else if (f.typ === 'vyber') {
        if (f.moznosti.length && f.moznosti.indexOf(v) < 0) return { ok: false, duvod: 'Pole „' + f.nazev + '“: vyber jednu z možností.' };
        ven[f.klic] = v;
      } else ven[f.klic] = v.slice(0, 200);
    }
    return { ok: true, hodnoty: ven };
  }

  // Ocisti a zkontroluje definici kodu (z formulare nebo ze souboru). Vrati { ok, kod } nebo { ok: false, duvod }.
  // stary = dosavadni definice tehoz kodu: jeho id a klice poli se zachovaji.
  function ocisti(k, stary) {
    if (!k || typeof k !== 'object') return { ok: false, duvod: 'Vadný kód.' };
    const nazev = String(k.nazev || '').trim().slice(0, 40);
    if (!nazev) return { ok: false, duvod: 'Kód musí mít název.' };
    const id = stary ? stary.id : klic(k.id || nazev);
    if (!id) return { ok: false, duvod: 'Z názvu kódu nejde vytvořit klíč, použij písmena nebo číslice.' };
    const pole = [], klice = [];
    const vstup = Array.isArray(k.pole) ? k.pole : [];
    for (let i = 0; i < vstup.length; i++) {
      const f = vstup[i] || {}, n = String(f.nazev || '').trim().slice(0, 40);
      if (!n) return { ok: false, duvod: 'Každé pole musí mít název.' };
      const typ = TYPY.indexOf(f.typ) >= 0 ? f.typ : 'text';
      const kl = f.klic && /^[a-z0-9_]{1,30}$/.test(f.klic) && klice.indexOf(f.klic) < 0 ? f.klic : volnyKlic(klic(n + (f.jednotka ? '_' + f.jednotka : '')), klice);
      klice.push(kl);
      const moznosti = (Array.isArray(f.moznosti) ? f.moznosti : String(f.moznosti || '').split(','))
        .map(function (m) { return String(m).trim(); }).filter(function (m) { return m; }).slice(0, 30);
      if (typ === 'vyber' && !moznosti.length) return { ok: false, duvod: 'Pole „' + n + '“ je výběr, zadej možnosti oddělené čárkou.' };
      pole.push({ klic: kl, nazev: n, typ: typ, jednotka: String(f.jednotka || '').trim().slice(0, 10), moznosti: typ === 'vyber' ? moznosti : [], povinne: !!f.povinne });
    }
    return { ok: true, kod: { id: id, nazev: nazev, zkratka: String(k.zkratka || nazev.slice(0, 2)).trim().slice(0, 3),
      barva: /^#[0-9a-fA-F]{6}$/.test(k.barva) ? k.barva : '#1F6B45', geometrie: GEOMETRIE.indexOf(k.geometrie) >= 0 ? k.geometrie : 'bod',
      pole: pole, vzor: typeof k.vzor === 'string' ? k.vzor.slice(0, 80) : VZOR } };
  }

  // Soubor s kody pro prenos do jineho projektu.
  function soubor(seznam, ted) { return { format: 'rtk-body-kody', verze: 1, vytvoreno: new Date(ted).toISOString(), kody: seznam }; }

  function ctiSoubor(text) {
    let s;
    try { s = JSON.parse(text); } catch (e) { throw new Error('Soubor není platný JSON.'); }
    if (!s || s.format !== 'rtk-body-kody' || !Array.isArray(s.kody)) throw new Error('Soubor neobsahuje kódy aplikace Zaměřeno.');
    return ocistiSeznam(s.kody, true);
  }

  // Ocisti cely seznam (ze souboru nebo ze zalohy). prisne = vadny kod vyhodi chybu, jinak se preskoci.
  function ocistiSeznam(seznam, prisne) {
    const ven = [], id = {};
    (Array.isArray(seznam) ? seznam : []).forEach(function (k) {
      const v = ocisti(k);
      if (!v.ok || id[v.kod.id]) { if (prisne) throw new Error(v.ok ? 'Kód „' + v.kod.nazev + '“ je v souboru dvakrát.' : v.duvod); return; }
      id[v.kod.id] = true;
      ven.push(v.kod);
    });
    return ven;
  }

  const api = { vychozi: vychozi, klic: klic, volnyKlic: volnyKlic, popisek: popisek, kontrola: kontrola, ocisti: ocisti, ocistiSeznam: ocistiSeznam,
    soubor: soubor, ctiSoubor: ctiSoubor, GEOMETRIE: GEOMETRIE, TYPY: TYPY, VZOR: VZOR };
  root.RTK = root.RTK || {};
  root.RTK.kody = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
