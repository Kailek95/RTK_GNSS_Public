// Export: body, linie a plochy, trasy a protokol vytyceni jako CSV, GeoJSON a GPX; soubor ZIP (bez komprese); zaloha projektu. Testuje se v Node.
(function (root) {
  'use strict';
  const kody = (typeof require !== 'undefined') ? require('./kody.js') : root.RTK.kody;

  function c(v, mist) { return (v === null || v === undefined || !isFinite(v)) ? '' : v.toFixed(mist); }

  // Jeden radek na mereni. historie = true prida i neplatna (nahrazena) mereni.
  function radky(jadro, historie) {
    const ven = [], pole = jadro.klicePoli();
    jadro.body.forEach(function (b) {
      jadro.mereniBodu(b.id).slice().reverse().forEach(function (m) {
        if (!m.platne && !historie) return;
        const o = jadro.opravene(m);
        const r = { id: m.id, bod: b.id, zakladna: m.zakladna, popisek: b.popisek, poznamka: b.poznamka || '', platne: m.platne ? 'ano' : 'ne',
          sirka: c(o.sirka, 8), delka: c(o.delka, 8), vyska_elipsoidicka: c(o.vyskaEl, 3), vyska_nadmorska: c(o.vyskaNm, 3),
          vztazna_zakladna: o.ramec, oprava_vychod: c(o.e, 3), oprava_sever: c(o.n, 3), oprava_vyska: c(o.u, 3),
          sirka_namerena: c(m.sirka, 8), delka_namerena: c(m.delka, 8), vyska_elipsoidicka_namerena: c(m.vyskaEl, 3),
          rozptyl_polohy_cm: cm(m.rozptylPoloha), rozptyl_vysky_cm: cm(m.rozptylVyska), vzorku: String(m.vzorku),
          vyska_vytycky: c(m.vyskaVytycky || 0, 3), od_zakladny_m: c(m.odZakladny, 1), cas: m.cas, fotek: String((jadro.pocetFotek && jadro.pocetFotek[b.id]) || 0),
          kod: b.kod || '', kvalita: m.kvalita || 'fix', bez_fixu: m.bezFixu ? 'ano' : 'ne',
          presnost_h_cm: cm(m.presnostH), presnost_v_cm: cm(m.presnostV), pdop: c(m.pdopMax, 1),
          druzic: typeof m.druzicMin === 'number' ? String(m.druzicMin) : '' };
        pole.forEach(function (k) { const v = (b.hodnoty || {})[k]; r['pole_' + k] = v === undefined || v === null ? '' : v === true ? 'ano' : v === false ? 'ne' : String(v); });
        // useky po vypadku fixu a kontrolni mereni; kontrola se tyka platneho mereni, u nahrazenych a u bodu bez fixu je prazdna
        const kon = m.platne ? jadro.kontrolaBodu(b.id, 0) : { stav: '', kontrola: null };
        r.useku = typeof m.useku === 'number' ? String(m.useku) : '';
        r.rozdil_useku_cm = cm(m.rozdilUseku); r.rozdil_useku_vyska_cm = cm(m.rozdilUsekuV); r.useky_sedi = typeof m.useku !== 'number' ? '' : m.usekyNesedi ? 'ne' : 'ano';
        r.kontrola = !kon.stav ? '' : kon.stav === 'overeno' || kon.stav === 'nesedi' ? kon.stav : 'neni';
        r.rozdil_kontroly_cm = kon.kontrola ? cm(kon.kontrola.vodorovne) : '';
        // bod spocitany z delek pasmem: z ceho vznikl a jak se delky shoduji
        const n = m.neprimo;
        r.urceni = !n ? 'druzice' : n.zpusob === 'primka' ? 'primka' : 'delky';
        r.pomocne_body = n ? n.pomocne.map(function (p) { return p.bod + (p.pasmo === null ? '' : '=' + p.pasmo.toFixed(3)); }).join(' ') : '';
        r.neshoda_delek_cm = n ? cm(n.neshoda) : '';
        ven.push(r);
      });
    });
    return ven;
  }

  function cm(v) { return typeof v === 'number' && isFinite(v) ? (v * 100).toFixed(1) : ''; }
  function tabulkaCsv(hlava, r) {
    return '\uFEFF' + [hlava.join(';')].concat(r.map(function (x) { return hlava.map(function (h) { return csvPole(String(x[h] === undefined ? '' : x[h])); }).join(';'); })).join('\r\n') + '\r\n';
  }

  function csvPole(v) { return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }

  // Oddelovac strednik, desetinna tecka, kodovani UTF-8 se znackou BOM (kvuli Excelu).
  // Nove sloupce se pridavaji jen na konec, aby se nerozbily tabulky, ktere export uz pouzivaji.
  const HLAVA = ['id', 'bod', 'zakladna', 'popisek', 'poznamka', 'platne', 'sirka', 'delka', 'vyska_elipsoidicka', 'vyska_nadmorska',
    'vztazna_zakladna', 'oprava_vychod', 'oprava_sever', 'oprava_vyska', 'sirka_namerena', 'delka_namerena', 'vyska_elipsoidicka_namerena',
    'rozptyl_polohy_cm', 'rozptyl_vysky_cm', 'vzorku', 'vyska_vytycky', 'od_zakladny_m', 'cas', 'fotek',
    'kod', 'kvalita', 'bez_fixu', 'presnost_h_cm', 'presnost_v_cm', 'pdop', 'druzic'];
  const HLAVA_KONEC = ['useku', 'rozdil_useku_cm', 'rozdil_useku_vyska_cm', 'useky_sedi', 'kontrola', 'rozdil_kontroly_cm',     // az za sloupci poli
    'urceni', 'pomocne_body', 'neshoda_delek_cm'];
  function csv(jadro, historie) {
    return tabulkaCsv(HLAVA.concat(jadro.klicePoli().map(function (k) { return 'pole_' + k; }), HLAVA_KONEC), radky(jadro, historie));
  }

  // Linie a plochy: jeden radek na utvar.
  function utvaryCsv(jadro) {
    return tabulkaCsv(['id', 'typ', 'nazev', 'kod', 'body', 'uzavrena', 'delka_m', 'delka_sikma_m', 'vymera_m2', 'poznamka'], jadro.utvary.map(function (u) {
      const v = jadro.vypocetUtvaru(u.id), pozn = [];
      if (v.krizi) pozn.push('strany se kříží, výměra se nepočítá');
      if (v.nenavazano) pozn.push('body z nenavázaných základen');
      if (v.bezFixu) pozn.push('obsahuje bod bez fixu');
      return { id: u.id, typ: u.typ, nazev: u.nazev || '', kod: u.kod || '', body: u.body.join(' '), uzavrena: u.uzavrena ? 'ano' : 'ne',
        delka_m: c(v.delka, 3), delka_sikma_m: c(v.sikma, 3), vymera_m2: v.vymera === null ? '' : c(v.vymera, 2), poznamka: pozn.join('; ') };
    }));
  }

  // Vrcholy tras: jeden radek na vrchol, souradnice po oprave z navazani zakladen.
  function trasyCsv(jadro) {
    const r = [];
    jadro.trasy.forEach(function (t) {
      jadro.usekyTrasy(t).forEach(function (u, iu) {
        u.forEach(function (v, iv) {
          r.push({ trasa: t.id, nazev: t.nazev || '', kod: t.kod || '', usek: String(iu + 1), vrchol: String(iv + 1), sirka: c(v.sirka, 8), delka: c(v.delka, 8),
            vyska_elipsoidicka: c(v.vyskaEl, 3), vyska_nadmorska: c(v.vyskaNm, 3), zakladna: t.zakladna, vztazna_zakladna: v.ramec, kvalita: v.k || '', presnost_h_cm: cm(v.h), cas: v.cas });
        });
      });
    });
    return tabulkaCsv(['trasa', 'nazev', 'kod', 'usek', 'vrchol', 'sirka', 'delka', 'vyska_elipsoidicka', 'vyska_nadmorska', 'zakladna', 'vztazna_zakladna', 'kvalita', 'presnost_h_cm', 'cas'], r);
  }

  function xml(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // Trasy ve formatu GPX 1.1 (zaznam trasy pro jine aplikace). Vyska je nadmorska.
  function gpx(jadro) {
    let t = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Zaměřeno" xmlns="http://www.topografix.com/GPX/1/1">\n';
    jadro.trasy.forEach(function (tr) {
      t += ' <trk>\n  <name>' + xml(tr.id + (tr.nazev ? ' ' + tr.nazev : '')) + '</name>\n';
      jadro.usekyTrasy(tr).forEach(function (u) {
        if (!u.length) return;
        t += '  <trkseg>\n';
        u.forEach(function (v) { t += '   <trkpt lat="' + v.sirka.toFixed(8) + '" lon="' + v.delka.toFixed(8) + '"><ele>' + v.vyskaNm.toFixed(3) + '</ele><time>' + xml(v.cas) + '</time></trkpt>\n'; });
        t += '  </trkseg>\n';
      });
      t += ' </trk>\n';
    });
    return t + '</gpx>\n';
  }

  // Protokol vytyceni: jeden radek na vytyceny bod. Odchylky = o kolik lezi zamereny bod od cile.
  function vytyceniCsv(jadro) {
    const r = [];
    jadro.body.forEach(function (b) {
      const v = b.vytyceni, m = jadro.platne(b.id);
      if (!v || !m) return;
      r.push({ cil: v.cil, nazev_cile: v.nazev || '', bod: b.id, mereni: m.id, odchylka_vychod_m: c(v.e, 3), odchylka_sever_m: c(v.n, 3), odchylka_vyska_m: c(v.u, 3),
        odchylka_vodorovna_m: c(v.vodorovne, 3), presnost_h_cm: cm(m.presnostH), presnost_v_cm: cm(m.presnostV), kvalita: m.kvalita || 'fix', cas: m.cas });
    });
    return tabulkaCsv(['cil', 'nazev_cile', 'bod', 'mereni', 'odchylka_vychod_m', 'odchylka_sever_m', 'odchylka_vyska_m', 'odchylka_vodorovna_m', 'presnost_h_cm', 'presnost_v_cm', 'kvalita', 'cas'], r);
  }

  function geojson(jadro, historie) {
    const prvky = radky(jadro, historie).map(function (x) {
      const v = Object.assign({ typ: 'mereni' }, x), sour = [Number(x.delka), Number(x.sirka)];
      if (x.vyska_elipsoidicka !== '') sour.push(Number(x.vyska_elipsoidicka));      // bod z delek pasmem vysku mit nemusi
      return { type: 'Feature', geometry: { type: 'Point', coordinates: sour }, properties: v };
    });
    jadro.zakladny.forEach(function (z) {
      prvky.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [Number(z.delka.toFixed(8)), Number(z.sirka.toFixed(8)), Number(z.vyska.toFixed(3))] },
        properties: { typ: 'zakladna', id: z.id, zpusob: z.zpusob, popis: z.popis || '', potvrzena: z.potvrzena,
          navazana_na: z.navazani ? z.navazani.na : '', aktualni: z.id === jadro.meta.aktualniZakladna ? 'ano' : 'ne' } });
    });
    const xy = function (p) { return [Number(p.delka.toFixed(8)), Number(p.sirka.toFixed(8))]; };
    const xyz = function (p) { return xy(p).concat(Number(p.vyskaEl.toFixed(3))); };
    jadro.utvary.forEach(function (u) {
      const body = u.body.map(function (b) { return jadro.polohaBodu(b); }).filter(function (x) { return x; }), v = jadro.vypocetUtvaru(u.id);
      // kdyz nektery bod nema vysku, je cely utvar bez vysek
      const sour = body.map(body.every(function (b) { return b.vyskaEl !== null; }) ? xyz : xy), plocha = u.typ === 'plocha' && sour.length >= 3;
      if (sour.length < 2) return;
      if (plocha || u.uzavrena) sour.push(sour[0]);
      const vl = { typ: u.typ, id: u.id, nazev: u.nazev || '', kod: u.kod || '', body: u.body.join(' ') };
      if (u.typ === 'plocha') { vl.obvod_m = Number(v.delka.toFixed(3)); vl.vymera_m2 = v.vymera === null ? null : Number(v.vymera.toFixed(2)); }
      else { vl.delka_m = Number(v.delka.toFixed(3)); vl.delka_sikma_m = v.sikma === null ? null : Number(v.sikma.toFixed(3)); }
      prvky.push({ type: 'Feature', geometry: plocha ? { type: 'Polygon', coordinates: [sour] } : { type: 'LineString', coordinates: sour }, properties: vl });
    });
    jadro.trasy.forEach(function (t) {
      const useky = jadro.usekyTrasy(t).filter(function (u) { return u.length > 1; }), s = jadro.souhrnTrasy(t.id);
      if (!useky.length) return;
      prvky.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: useky.map(function (u) { return u.map(xyz); }) },
        properties: { typ: 'trasa', id: t.id, nazev: t.nazev || '', kod: t.kod || '', zakladna: t.zakladna, delka_m: Number(s.delka.toFixed(3)), vrcholu: s.vrcholu, zacatek: t.zacatek, konec: t.konec || '' } });
    });
    jadro.cile.forEach(function (x) {
      prvky.push({ type: 'Feature', geometry: { type: 'Point', coordinates: x.vyska === null ? [x.delka, x.sirka] : [x.delka, x.sirka, x.vyska] },
        properties: { typ: 'cil', id: x.id, nazev: x.nazev, poznamka: x.poznamka || '', puvod: x.puvod, stav: x.stav, vytyceny_bod: x.bod || '' } });
    });
    return JSON.stringify({ type: 'FeatureCollection', features: prvky }, null, 1);
  }

  // ---------- ZIP bez komprese
  let tabulka = null;
  function crc32(d) {
    if (!tabulka) {
      tabulka = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); tabulka[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < d.length; i++) c = tabulka[(c ^ d[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // soubory = [{ nazev: 'fotky/P1_1.jpg', data: Uint8Array }], vraci Uint8Array
  function zip(soubory, kdy) {
    const kod = new TextEncoder(), casti = [], adresar = [];
    const d = kdy || new Date();
    const cas = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const den = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let posun = 0;
    soubory.forEach(function (s) {
      const jm = kod.encode(s.nazev), crc = crc32(s.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, cas, true); h.setUint16(12, den, true); h.setUint32(14, crc, true);
      h.setUint32(18, s.data.length, true); h.setUint32(22, s.data.length, true); h.setUint16(26, jm.length, true); h.setUint16(28, 0, true);
      casti.push(new Uint8Array(h.buffer), jm, s.data);
      const a = new DataView(new ArrayBuffer(46));
      a.setUint32(0, 0x02014b50, true); a.setUint16(4, 20, true); a.setUint16(6, 20, true); a.setUint16(8, 0x0800, true); a.setUint16(10, 0, true);
      a.setUint16(12, cas, true); a.setUint16(14, den, true); a.setUint32(16, crc, true);
      a.setUint32(20, s.data.length, true); a.setUint32(24, s.data.length, true); a.setUint16(28, jm.length, true);
      a.setUint32(42, posun, true);
      adresar.push(new Uint8Array(a.buffer), jm);
      posun += 30 + jm.length + s.data.length;
    });
    let delkaAdr = 0;
    adresar.forEach(function (x) { delkaAdr += x.length; });
    const k = new DataView(new ArrayBuffer(22));
    k.setUint32(0, 0x06054b50, true); k.setUint16(8, soubory.length, true); k.setUint16(10, soubory.length, true);
    k.setUint32(12, delkaAdr, true); k.setUint32(16, posun, true);
    const vse = casti.concat(adresar, [new Uint8Array(k.buffer)]);
    const ven = new Uint8Array(posun + delkaAdr + 22);
    let i = 0;
    vse.forEach(function (x) { ven.set(x, i); i += x.length; });
    return ven;
  }

  // ---------- uplna zaloha projektu (soubor zaloha.json v ZIPu); to, co se exportuje, jde zase nacist
  // fotky = [{ soubor: 'fotky/P1_1.jpg', bod: 'P1', cas }]
  function zaloha(jadro, nazev, fotky, ted) {
    jadro.kody();        // kody jedou v meta; projekt, ktery je jeste nema, dostane vychozi sadu
    return { format: 'rtk-body-zaloha', verze: 4, projekt: nazev, vytvoreno: new Date(ted).toISOString(),
      zakladny: jadro.zakladny, body: jadro.body, mereni: jadro.mereni, utvary: jadro.utvary, trasy: jadro.trasy, cile: jadro.cile,
      meta: jadro.meta, fotky: fotky || [] };
  }

  function jeCislo(v) { return typeof v === 'number' && isFinite(v); }
  function neboNull(v) { return v === null || jeCislo(v); }

  // Hodnoty jednoho mereni. Bod z delek pasmem (neprimo) nema rozptyl ani vzorky a muze byt bez vysky; ostatnim nesmi chybet nic.
  function dobreHodnoty(m, bod) {
    if (![m.sirka, m.delka, m.vzorku].every(jeCislo)) return false;
    const n = m.neprimo;
    if (n === undefined || n === null) return [m.vyskaEl, m.vyskaNm, m.rozptylPoloha, m.rozptylVyska].every(jeCislo);
    return jeCislo(m.vyskaEl) === jeCislo(m.vyskaNm) && [m.vyskaEl, m.vyskaNm, m.rozptylPoloha, m.rozptylVyska].every(neboNull) &&
      (n.zpusob === 'delky' || n.zpusob === 'primka') && Array.isArray(n.pomocne) && n.pomocne.length >= 2 && [n.obvod, n.prevyseni, n.uhel, n.neshoda].every(neboNull) &&
      n.pomocne.every(function (p) { return p && p.bod in bod && typeof p.mereni === 'string' && neboNull(p.pasmo) && neboNull(p.zbytek); }) &&
      (n.zpusob === 'primka' ? ['mezi', 'za_druhym', 'za_prvnim'].indexOf(n.kde) >= 0 : !!n.strana && typeof n.strana.kde === 'string');
  }

  // Zkontroluje text zalohy a vrati { projekt, stav: { zakladny, body, mereni, meta }, fotky }. Pri chybe vyhodi Error s ceskou zpravou.
  function ctiZalohu(text) {
    let z;
    try { z = JSON.parse(text); } catch (e) { throw new Error('Záloha není platný JSON.'); }
    if (!z || z.format !== 'rtk-body-zaloha') throw new Error('Soubor není záloha aplikace Zaměřeno.');
    if ([1, 2, 3, 4].indexOf(z.verze) < 0) throw new Error('Záloha je z novější verze aplikace (verze ' + z.verze + ').');
    if (!Array.isArray(z.zakladny) || !Array.isArray(z.body) || !Array.isArray(z.mereni)) throw new Error('V záloze chybí základny, body nebo měření.');
    const zak = {}, bod = {};
    let maxB = 0, maxP = 0;
    z.zakladny.forEach(function (b) {
      if (!b || !/^B[1-9]\d*$/.test(b.id) || zak[b.id] || ![b.x, b.y, b.z, b.sirka, b.delka, b.vyska].every(jeCislo) || typeof b.potvrzena !== 'string')
        throw new Error('Záloha obsahuje vadnou základnu' + (b && b.id ? ' ' + b.id : '') + '.');
      zak[b.id] = true; maxB = Math.max(maxB, Number(b.id.slice(1)));
    });
    z.zakladny.forEach(function (b) { if (b.navazani && (!zak[b.navazani.na] || ![b.navazani.e, b.navazani.n, b.navazani.u].every(jeCislo))) throw new Error('Základna ' + b.id + ' má vadné navázání.'); });
    z.body.forEach(function (b) {
      if (!b || !/^P[1-9]\d*$/.test(b.id) || bod[b.id] || typeof b.popisek !== 'string' || !b.popisek.trim()) throw new Error('Záloha obsahuje vadný bod' + (b && b.id ? ' ' + b.id : '') + '.');
      bod[b.id] = 0; maxP = Math.max(maxP, Number(b.id.slice(1)));
    });
    const klice = {};
    z.mereni.forEach(function (m) {
      if (!m || !(m.bod in bod) || !zak[m.zakladna] || m.id !== m.bod + '_' + m.zakladna || !dobreHodnoty(m, bod) ||
          typeof m.cas !== 'string' || isNaN(Date.parse(m.cas)) || typeof m.platne !== 'boolean')
        throw new Error('Záloha obsahuje vadné měření' + (m && m.id ? ' ' + m.id : '') + '.');
      m.klic = m.id + '@' + m.cas;
      if (klice[m.klic]) throw new Error('Měření ' + m.id + ' je v záloze dvakrát.');
      klice[m.klic] = true;
      if (m.platne) bod[m.bod]++;
    });
    Object.keys(bod).forEach(function (id) { if (bod[id] !== 1) throw new Error('Bod ' + id + ' nemá právě jedno platné měření.'); });
    const m0 = (z.meta && typeof z.meta === 'object') ? z.meta : {};
    const citac = function (klic, nejvyssi) { return Math.max(nejvyssi + 1, Number.isInteger(m0[klic]) ? m0[klic] : 1); };
    // verze 2: kody, linie a plochy, trasy, cile vytyceni. Zaloha verze 1 je nema a dostane vychozi hodnoty.
    // verze 3: mereni nese useky po vypadku fixu; ve starsich zalohach chybi a berou se jako nezname.
    // verze 4: mereni muze byt neprime (z delek pasmem) a pak nemusi mit vysku. Starsi verze aplikace by takovy bod nacist neumely.
    const seznamKodu = Array.isArray(m0.kody) ? kody.ocistiSeznam(m0.kody, false) : kody.vychozi(), kod = {};
    seznamKodu.forEach(function (k) { kod[k.id] = true; });
    z.body.forEach(function (b) {
      if (b.kod !== undefined && b.kod !== null && !kod[b.kod]) throw new Error('Bod ' + b.id + ' má kód „' + b.kod + '“, který v záloze není.');
      if (b.hodnoty !== undefined && (!b.hodnoty || typeof b.hodnoty !== 'object')) throw new Error('Bod ' + b.id + ' má vadné hodnoty polí.');
    });
    const utvary = Array.isArray(z.utvary) ? z.utvary : [], trasy = Array.isArray(z.trasy) ? z.trasy : [], cile = Array.isArray(z.cile) ? z.cile : [];
    const idU = {}, idT = {}, idC = {};
    let maxL = 0, maxA = 0, maxT = 0, maxC = 0;
    utvary.forEach(function (u) {
      const plocha = u && u.typ === 'plocha';
      if (!u || (u.typ !== 'linie' && !plocha) || !(plocha ? /^A[1-9]\d*$/ : /^L[1-9]\d*$/).test(u.id) || idU[u.id] || !Array.isArray(u.body) || !u.body.length ||
          !u.body.every(function (b) { return b in bod; }) || (u.kod && !kod[u.kod]))
        throw new Error('Záloha obsahuje vadnou linii nebo plochu' + (u && u.id ? ' ' + u.id : '') + '.');
      idU[u.id] = true;
      if (plocha) maxA = Math.max(maxA, Number(u.id.slice(1))); else maxL = Math.max(maxL, Number(u.id.slice(1)));
    });
    trasy.forEach(function (t) {
      if (!t || !/^T[1-9]\d*$/.test(t.id) || idT[t.id] || !zak[t.zakladna] || !Array.isArray(t.useky) || (t.kod && !kod[t.kod]) ||
          !t.useky.every(function (u) { return Array.isArray(u) && u.every(function (v) { return v && [v.sirka, v.delka, v.vyskaEl, v.vyskaNm].every(jeCislo) && typeof v.cas === 'string'; }); }))
        throw new Error('Záloha obsahuje vadnou trasu' + (t && t.id ? ' ' + t.id : '') + '.');
      idT[t.id] = true; maxT = Math.max(maxT, Number(t.id.slice(1)));
      t.stav = 'hotovo';
    });
    cile.forEach(function (x) {
      if (!x || !/^C[1-9]\d*$/.test(x.id) || idC[x.id] || typeof x.nazev !== 'string' || !x.nazev.trim() || !jeCislo(x.sirka) || !jeCislo(x.delka) ||
          !(x.vyska === null || jeCislo(x.vyska)) || (x.bod && !(x.bod in bod)))
        throw new Error('Záloha obsahuje vadný cíl vytyčení' + (x && x.id ? ' ' + x.id : '') + '.');
      idC[x.id] = true; maxC = Math.max(maxC, Number(x.id.slice(1)));
    });
    const nast = {};      // nastaveni mereni, trasy a vytyceni: jen cisla a prepinace
    ['nastaveni', 'trasa', 'vytyceni'].forEach(function (k) {
      const o = m0[k];
      if (o && typeof o === 'object' && Object.keys(o).every(function (x) { return jeCislo(o[x]) || typeof o[x] === 'boolean'; })) nast[k] = o;
    });
    const meta = Object.assign(nast, { klic: 'meta', aktualniZakladna: zak[m0.aktualniZakladna] ? m0.aktualniZakladna : null,
      dalsiBod: citac('dalsiBod', maxP), dalsiZakladna: citac('dalsiZakladna', maxB),
      dalsiLinie: citac('dalsiLinie', maxL), dalsiPlocha: citac('dalsiPlocha', maxA), dalsiTrasa: citac('dalsiTrasa', maxT), dalsiCil: citac('dalsiCil', maxC),
      vyskaVytycky: jeCislo(m0.vyskaVytycky) && m0.vyskaVytycky >= 0 && m0.vyskaVytycky <= 10 ? m0.vyskaVytycky : 0, kody: seznamKodu,
      posledniKody: (Array.isArray(m0.posledniKody) ? m0.posledniKody : []).filter(function (k) { return kod[k]; }) });
    delete meta.odklad;
    const fotky = (Array.isArray(z.fotky) ? z.fotky : []).filter(function (f) { return f && typeof f.soubor === 'string' && (f.bod in bod); })
      .map(function (f) { return { soubor: f.soubor, bod: f.bod, cas: typeof f.cas === 'string' ? f.cas : null }; });
    return { projekt: typeof z.projekt === 'string' && z.projekt.trim() ? z.projekt.trim().slice(0, 60) : 'Import',
      stav: { zakladny: z.zakladny, body: z.body, mereni: z.mereni, utvary: utvary, trasy: trasy, cile: cile, meta: meta }, fotky: fotky };
  }

  // Precte ZIP (bez komprese nebo s kompresi deflate) a vrati [{ nazev, data: Uint8Array }].
  async function ctiZip(d) {
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength), dek = new TextDecoder();
    let k = -1;
    for (let i = d.length - 22; i >= Math.max(0, d.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { k = i; break; }
    if (k < 0) throw new Error('Soubor není ZIP.');
    const pocet = v.getUint16(k + 10, true), ven = [];
    let a = v.getUint32(k + 16, true);
    if (a === 0xFFFFFFFF || pocet === 0xFFFF) throw new Error('Příliš velký ZIP (formát ZIP64) aplikace nenačte.');
    for (let i = 0; i < pocet; i++) {
      if (a + 46 > d.length || v.getUint32(a, true) !== 0x02014b50) throw new Error('ZIP je poškozený.');
      const zpusob = v.getUint16(a + 10, true), komp = v.getUint32(a + 20, true), jm = v.getUint16(a + 28, true), ex = v.getUint16(a + 30, true), kom = v.getUint16(a + 32, true), lok = v.getUint32(a + 42, true);
      const nazev = dek.decode(d.subarray(a + 46, a + 46 + jm));
      a += 46 + jm + ex + kom;
      if (nazev.slice(-1) === '/') continue;
      if (lok + 30 > d.length || v.getUint32(lok, true) !== 0x04034b50) throw new Error('ZIP je poškozený.');
      const zac = lok + 30 + v.getUint16(lok + 26, true) + v.getUint16(lok + 28, true);
      if (zac + komp > d.length) throw new Error('ZIP je poškozený.');
      const kus = d.subarray(zac, zac + komp);
      let data;
      if (zpusob === 0) data = kus.slice();
      else if (zpusob === 8 && typeof DecompressionStream !== 'undefined')
        data = new Uint8Array(await new Response(new Blob([kus]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else throw new Error('ZIP používá kompresi, kterou aplikace neumí rozbalit.');
      ven.push({ nazev: nazev, data: data });
    }
    return ven;
  }

  // Nazev souboru z nazvu projektu: bez diakritiky a zvlastnich znaku.
  function slug(nazev) {
    const s = String(nazev || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return s || 'projekt';
  }

  const api = { zaloha: zaloha, ctiZalohu: ctiZalohu, ctiZip: ctiZip, slug: slug, radky: radky, csv: csv, utvaryCsv: utvaryCsv, trasyCsv: trasyCsv, gpx: gpx, vytyceniCsv: vytyceniCsv, geojson: geojson, zip: zip, crc32: crc32 };
  root.RTK = root.RTK || {};
  root.RTK.exp = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
