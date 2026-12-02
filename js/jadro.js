// Jadro aplikace: rozpoznani zakladny, potvrzovani, prumerovani bodu, prideleni ID.
// Nesaha na prohlizec ani na uloziste; cas dostava zvenku. Testuje se v Node (app/test/test.js).
// Zakladna se nikdy nezaklada sama: nova i znama se potvrzuje, do te doby je mereni zastavene.
(function (root) {
  'use strict';
  const geo = (typeof require !== 'undefined') ? require('./geo.js') : root.RTK.geo;

  const PRAH_ZAKLADNA = 0.02;   // m: vetsi rozdil polohy = jina zakladna
  const DOBA_PRUMERU = 15000;   // ms
  const MIN_VZORKU = 25;        // nejmene vzorku s fixem (5 s), jinak se bod neulozi
  const STARI_DAT = 2000;       // ms: starsi poloha se bere jako vypadek dat
  const KVALITA_FIX = 4;
  const DOBA_UCHOVANI = 7 * 86400000;   // ms: tak dlouho po poslednim mereni zustavaji data v zarizeni
  const PRAH_OVERENI = 0.01;    // m: shoda vysilane polohy s polohou odeslanou zakladne
  const PRAH_POSUN = 0.10;      // m: posun pri znovuzamereni, na ktery aplikace upozorni
  const PRAH_NESHODA = 0.03;    // m: neshoda spolecnych bodu pri navazani zakladen

  // stav = { zakladny: [], body: [], mereni: [], meta: { aktualniZakladna, dalsiBod, dalsiZakladna } }
  // uloz(sklad, objekt) se vola pri kazde zmene, ktera ma prezit zavreni aplikace.
  function Jadro(stav, uloz) {
    stav = stav || {};
    this.zakladny = stav.zakladny || [];
    this.body = stav.body || [];
    this.mereni = stav.mereni || [];
    this.meta = Object.assign({ klic: 'meta', aktualniZakladna: null, dalsiBod: 1, dalsiZakladna: 1, vyskaVytycky: 0 }, stav.meta || {});
    this.mereni.forEach(function (m) { if (!m.klic) m.klic = m.id + '@' + m.cas; });
    this.uloz = uloz || function () {};
    this.gga = null;            // posledni poloha
    this.casGga = 0;
    this.vysilana = null;       // posledni poloha zakladny z $PBASE {x,y,z}
    this.casVysilane = 0;
    this.stavZakladny = 'zadna';   // 'zadna' = jeste neprisla, 'ok' = potvrzena, 'ceka' = ceka na rozhodnuti
    this.navrh = null;          // { typ: 'nova' | 'znama', id, rozdil, x, y, z }
    this.odlozeno = false;      // uzivatel vyzvu zavrel bez rozhodnuti
    this.prumer = null;         // probihajici nebo dokonceny prumer
    this.ocekavana = null;      // poloha odeslana zakladne, ceka se, az ji zacne vysilat
  }

  Jadro.prototype.aktualni = function () {
    const id = this.meta.aktualniZakladna;
    return this.zakladny.find(function (z) { return z.id === id; }) || null;
  };

  Jadro.prototype.prijmi = function (z, ted) {
    if (!z) return;
    if (z.typ === 'GGA') {
      this.gga = z;
      this.casGga = ted;
      const p = this.prumer;
      if (p && !p.konec && z.kvalita === KVALITA_FIX && z.lat !== null && z.vyskaEl !== null)
        p.vzorky.push({ lat: z.lat, lon: z.lon, el: z.vyskaEl, nm: z.vyskaNm });
    } else if (z.typ === 'PBASE') {
      this.vysilana = { x: z.x, y: z.y, z: z.z };
      this.casVysilane = ted;
      this.vyhodnotZakladnu();
    }
  };

  // Porovna vysilanou polohu s aktualni zakladnou. Nikdy nic nezaklada, jen pripravi navrh.
  Jadro.prototype.vyhodnotZakladnu = function () {
    const v = this.vysilana, akt = this.aktualni();
    const rozdil = akt ? geo.vzdalenost(akt, v) : null;
    if (akt && rozdil <= PRAH_ZAKLADNA) {
      this.stavZakladny = 'ok';
      this.navrh = null;
      this.odlozeno = false;
      if (this.ocekavana && geo.vzdalenost(this.ocekavana, v) <= PRAH_OVERENI) this.ocekavana = null;
      return;
    }
    let znama = null, nej = PRAH_ZAKLADNA;
    this.zakladny.forEach(function (z) {
      const d = geo.vzdalenost(z, v);
      if (d <= nej) { nej = d; znama = z; }
    });
    const stary = this.navrh;
    if (stary && geo.vzdalenost(stary, v) > PRAH_ZAKLADNA) this.odlozeno = false;   // jina poloha: zeptat se znovu
    this.navrh = {
      typ: znama ? 'znama' : 'nova',
      id: znama ? znama.id : 'B' + this.meta.dalsiZakladna,
      rozdil: rozdil, odId: akt ? akt.id : null,
      x: v.x, y: v.y, z: v.z
    };
    const o = this.ocekavana;
    if (o && geo.vzdalenost(o, v) <= PRAH_OVERENI) {      // zakladna vysila to, co jsme ji poslali
      this.navrh.overeno = true;
      this.navrh.zpusob = o.zpusob;
      this.navrh.info = o.info || {};
      if (o.jako) { this.navrh.typ = 'znama'; this.navrh.id = o.jako; this.navrh.aktualizace = true; }
    }
    this.stavZakladny = 'ceka';
    if (this.prumer && !this.prumer.konec) this.zrusPrumer('Základna se během měření změnila.');
  };

  // Vola se jen po vyslovnem potvrzeni uzivatele.
  Jadro.prototype.potvrdZakladnu = function (ted) {
    const n = this.navrh, ja = this;
    if (this.stavZakladny !== 'ceka' || !n) return null;
    const cas = new Date(ted).toISOString(), info = n.info || {};
    const g = geo.ecefNaGeo(n.x, n.y, n.z);
    let z;
    if (n.typ === 'nova') {
      z = { id: n.id, x: n.x, y: n.y, z: n.z, sirka: g.lat, delka: g.lon, vyska: g.h,
            zpusob: n.zpusob || 'zprumerovani', vyskaAnteny: info.vyskaAnteny === undefined ? null : info.vyskaAnteny,
            popis: info.popis || '', znamyBod: info.znamyBod || null, puvod: info.puvod || null, navazani: null,
            zalozena: cas, potvrzena: cas, potvrzeni: [cas] };
      this.zakladny.push(z);
      this.meta.dalsiZakladna++;
      if (info.navazatNa && this.zakladna(info.navazatNa))   // stanoviste zamerene predem: od zacatku ve stejnem ramci
        z.navazani = { na: this.ramec(info.navazatNa).koren, e: 0, n: 0, u: 0, bodu: 0, neshoda: 0, cas: cas, zdroj: 'stanoviste' };
      if (info.navazat) {                      // zpusob 3: body provizorni zakladny prepocitat stejnou opravou
        const stara = this.zakladny.find(function (b) { return b.id === info.navazat.zakladna; });
        if (stara) {
          stara.navazani = { na: z.id, e: info.navazat.e, n: info.navazat.n, u: info.navazat.u, bodu: 0, neshoda: 0, cas: cas, zdroj: 'znamy_bod' };
          this.uloz('zakladny', stara);
        }
      }
    } else {
      z = this.zakladny.find(function (b) { return b.id === n.id; });
      z.potvrzena = cas;
      z.potvrzeni = (z.potvrzeni || []).concat(cas);
      if (n.aktualizace) {                     // stejna znacka, jina vyska anteny: vysilana poloha se zmenila
        z.x = n.x; z.y = n.y; z.z = n.z; z.sirka = g.lat; z.delka = g.lon; z.vyska = g.h;
        if (info.vyskaAnteny !== undefined) z.vyskaAnteny = info.vyskaAnteny;
      }
    }
    this.meta.aktualniZakladna = z.id;
    this.stavZakladny = 'ok';
    this.navrh = null;
    this.odlozeno = false;
    this.ocekavana = null;
    this.uloz('zakladny', z);
    this.uloz('meta', this.meta);
    return z;
  };

  // Zapamatuje polohu odeslanou zakladne. poloha {x,y,z}, zpusob 'soubor' | 'znamy_bod', info se ulozi k zakladne.
  // jako = id existujici zakladny, ktera stoji na teze znacce (pokracuje se pod jejim ID).
  Jadro.prototype.ocekavej = function (poloha, zpusob, info, jako) {
    this.ocekavana = { x: poloha.x, y: poloha.y, z: poloha.z, zpusob: zpusob, info: info || {}, jako: jako || null };
  };
  Jadro.prototype.zrusOcekavani = function () { this.ocekavana = null; };

  Jadro.prototype.nastavZakladnu = function (id, zmeny) {
    const z = this.zakladny.find(function (b) { return b.id === id; });
    if (!z) return null;
    if (zmeny.vyskaAnteny !== undefined) z.vyskaAnteny = zmeny.vyskaAnteny;
    if (zmeny.popis !== undefined) z.popis = zmeny.popis;
    this.uloz('zakladny', z);
    return z;
  };

  Jadro.prototype.nastavVytycku = function (vyska) {
    this.meta.vyskaVytycky = vyska;
    this.uloz('meta', this.meta);
  };

  // "Teď ne": vyzva se zavre, mereni zustava zastavene.
  Jadro.prototype.odlozZakladnu = function () { if (this.stavZakladny === 'ceka') this.odlozeno = true; };

  Jadro.prototype.dataCerstva = function (ted) { return !!this.gga && ted - this.casGga <= STARI_DAT; };

  Jadro.prototype.muzeMerit = function (ted) {
    if (this.prumer) return { ok: false, duvod: 'Měření už běží.' };
    if (!this.dataCerstva(ted)) return { ok: false, duvod: 'Z roveru nepřicházejí data.' };
    if (this.stavZakladny === 'zadna') return { ok: false, duvod: 'Čekám na polohu základny.' };
    if (this.stavZakladny === 'ceka') return { ok: false, duvod: 'Nejdřív rozhodni o základně.' };
    if (this.gga.kvalita !== KVALITA_FIX) return { ok: false, duvod: 'Bod jde zaměřit jen s RTK fixem.' };
    return { ok: true, duvod: '' };
  };

  // volby.bod = ID existujiciho bodu (znovuzamereni); volby.ucel = 'znamy' (zamereni znameho bodu, neuklada se)
  Jadro.prototype.zacniPrumer = function (ted, volby) {
    if (!this.muzeMerit(ted).ok) return false;
    volby = volby || {};
    if (volby.bod && !this.bod(volby.bod)) return false;
    this.prumer = { start: ted, konec: 0, vzorky: [], zakladna: this.meta.aktualniZakladna, vysledek: null, chyba: '',
                    bod: volby.bod || null, ucel: volby.ucel || 'bod', porovnani: null };
    return true;
  };

  Jadro.prototype.zrusPrumer = function (duvod) {
    if (!this.prumer) return;
    this.prumer.konec = this.prumer.konec || 1;
    this.prumer.vysledek = null;
    this.prumer.chyba = duvod || 'Měření zrušeno.';
  };

  Jadro.prototype.zahodPrumer = function () { this.prumer = null; };

  // Vola se pravidelne; po 15 s uzavre prumer.
  Jadro.prototype.tik = function (ted) {
    const p = this.prumer;
    if (!p || p.konec || ted - p.start < DOBA_PRUMERU) return;
    p.konec = ted;
    const n = p.vzorky.length;
    if (n < MIN_VZORKU) {
      p.chyba = 'Málo vzorků s RTK fixem (' + n + ' z nejméně ' + MIN_VZORKU + '). Zkus to znovu.';
      return;
    }
    const s = { lat: 0, lon: 0, el: 0, nm: 0 };
    p.vzorky.forEach(function (v) { s.lat += v.lat; s.lon += v.lon; s.el += v.el; s.nm += v.nm; });
    const lat = s.lat / n, lon = s.lon / n, el = s.el / n, nm = s.nm / n;
    const m = geo.metryNaStupen(lat);
    let vh = 0, vv = 0;
    p.vzorky.forEach(function (v) {
      const dn = (v.lat - lat) * m.sever, de = (v.lon - lon) * m.vychod;
      vh += dn * dn + de * de;
      vv += (v.el - el) * (v.el - el);
    });
    const tyc = this.meta.vyskaVytycky || 0;      // vysky se vztahuji ke spicce vytycky
    p.vysledek = { sirka: lat, delka: lon, vyskaEl: el - tyc, vyskaNm: nm - tyc, vyskaVytycky: tyc, vzorku: n,
                   rozptylPoloha: Math.sqrt(vh / n), rozptylVyska: Math.sqrt(vv / n),
                   odZakladny: this.vzdalenostOdZakladny() };
    if (p.bod) p.porovnani = this.porovnej(p.bod, p.vysledek, p.zakladna);
  };

  Jadro.prototype.podilPrumeru = function (ted) {
    const p = this.prumer;
    if (!p) return 0;
    return p.konec ? 1 : Math.min(1, (ted - p.start) / DOBA_PRUMERU);
  };

  // Ulozi dokonceny prumer jako novy bod. Vrati { ok, id } nebo { ok: false, duvod }.
  Jadro.prototype.ulozBod = function (popisek, poznamka, ted) {
    const p = this.prumer;
    if (!p || !p.vysledek || p.bod || p.ucel !== 'bod') return { ok: false, duvod: 'Není co uložit.' };
    popisek = (popisek || '').trim();
    if (!popisek) return { ok: false, duvod: 'Vyplň popisek bodu.' };
    if (this.stavZakladny !== 'ok' || this.meta.aktualniZakladna !== p.zakladna)
      return { ok: false, duvod: 'Základna se změnila, bod zaměř znovu.' };
    const cas = new Date(ted).toISOString();
    const bod = { id: 'P' + this.meta.dalsiBod, cislo: this.meta.dalsiBod, popisek: popisek,
                  poznamka: (poznamka || '').trim(), vytvoren: cas };
    const mer = Object.assign({ id: bod.id + '_' + p.zakladna, bod: bod.id, zakladna: p.zakladna, cas: cas, platne: true }, p.vysledek);
    mer.klic = mer.id + '@' + cas;
    this.body.push(bod);
    this.mereni.push(mer);
    this.meta.dalsiBod++;
    this.prumer = null;
    this.uloz('body', bod);
    this.uloz('mereni', mer);
    this.uloz('meta', this.meta);
    return { ok: true, id: mer.id };
  };

  Jadro.prototype.bod = function (id) { return this.body.find(function (b) { return b.id === id; }) || null; };
  Jadro.prototype.zakladna = function (id) { return this.zakladny.find(function (z) { return z.id === id; }) || null; };
  Jadro.prototype.mereniBodu = function (id) {
    return this.mereni.filter(function (m) { return m.bod === id; }).sort(function (a, b) { return a.cas < b.cas ? 1 : -1; });
  };
  Jadro.prototype.platne = function (id) { return this.mereni.find(function (m) { return m.bod === id && m.platne; }) || null; };

  Jadro.prototype.upravBod = function (id, popisek, poznamka) {
    const b = this.bod(id);
    popisek = (popisek || '').trim();
    if (!b) return { ok: false, duvod: 'Bod neexistuje.' };
    if (!popisek) return { ok: false, duvod: 'Vyplň popisek bodu.' };
    b.popisek = popisek;
    b.poznamka = (poznamka || '').trim();
    this.uloz('body', b);
    return { ok: true };
  };

  // Soucet oprav z navazani: do jake zakladny (koren) a o kolik metru se maji posunout body dane zakladny.
  Jadro.prototype.ramec = function (id) {
    let e = 0, n = 0, u = 0, z = this.zakladna(id), kroku = 0;
    while (z && z.navazani && kroku++ < 20) {
      e += z.navazani.e; n += z.navazani.n; u += z.navazani.u;
      z = this.zakladna(z.navazani.na);
    }
    return { koren: z ? z.id : id, e: e, n: n, u: u };
  };

  // Souradnice mereni po oprave z navazani zakladen. Namerene hodnoty se nemeni.
  Jadro.prototype.opravene = function (m) {
    const r = this.ramec(m.zakladna), g = geo.posunGeo(m.sirka, m.delka, 0, r.e, r.n, r.u);
    return { sirka: g.lat, delka: g.lon, vyskaEl: m.vyskaEl + r.u, vyskaNm: m.vyskaNm + r.u, ramec: r.koren,
             opraveno: r.koren !== m.zakladna, e: r.e, n: r.n, u: r.u };
  };

  // Posun noveho vysledku proti platnemu mereni bodu.
  Jadro.prototype.porovnej = function (bodId, vysledek, zakladnaId) {
    const stare = this.platne(bodId);
    if (!stare) return null;
    const a = this.opravene(stare), b = this.opravene(Object.assign({ zakladna: zakladnaId }, vysledek));
    const m = geo.metryNaStupen(a.sirka), dn = (b.sirka - a.sirka) * m.sever, de = (b.delka - a.delka) * m.vychod;
    const vod = Math.hypot(dn, de);
    let az = Math.atan2(de, dn) * 180 / Math.PI;
    if (az < 0) az += 360;
    const jina = stare.zakladna !== zakladnaId;
    return { vuci: stare.id, vodorovne: vod, azimut: az, dVyska: b.vyskaEl - a.vyskaEl, e: de, n: dn,
             jinaZakladna: jina, navazano: !jina || a.ramec === b.ramec, velky: vod > PRAH_POSUN };
  };

  // Ulozi dokoncene znovuzamereni jako platne mereni bodu; dosavadni platne jde do historie.
  Jadro.prototype.ulozZnovu = function (ted) {
    const p = this.prumer, ja = this;
    if (!p || !p.vysledek || !p.bod) return { ok: false, duvod: 'Není co uložit.' };
    if (this.stavZakladny !== 'ok' || this.meta.aktualniZakladna !== p.zakladna)
      return { ok: false, duvod: 'Základna se změnila, bod zaměř znovu.' };
    const cas = new Date(ted).toISOString();
    this.mereniBodu(p.bod).forEach(function (m) { if (m.platne) { m.platne = false; ja.uloz('mereni', m); } });
    const mer = Object.assign({ id: p.bod + '_' + p.zakladna, bod: p.bod, zakladna: p.zakladna, cas: cas, platne: true }, p.vysledek);
    mer.klic = mer.id + '@' + cas;
    if (p.porovnani) mer.posun = { vuci: p.porovnani.vuci, vodorovne: p.porovnani.vodorovne, dVyska: p.porovnani.dVyska };
    this.mereni.push(mer);
    this.prumer = null;
    this.uloz('mereni', mer);
    return { ok: true, id: mer.id };
  };

  // Navrh navazani zakladny odId na zakladnu naId pres body zmerene s obema.
  Jadro.prototype.navrhNavazani = function (odId, naId) {
    const ja = this, body = [];
    this.body.forEach(function (b) {
      const mm = ja.mereniBodu(b.id);                    // nejnovejsi napred
      const a = mm.find(function (m) { return m.zakladna === odId; }), c = mm.find(function (m) { return m.zakladna === naId; });
      if (!a || !c) return;
      const m = geo.metryNaStupen(a.sirka);
      body.push({ bod: b.id, popisek: b.popisek, e: (c.delka - a.delka) * m.vychod, n: (c.sirka - a.sirka) * m.sever, u: c.vyskaEl - a.vyskaEl });
    });
    const k = body.length, o = { e: 0, n: 0, u: 0 };
    body.forEach(function (b) { o.e += b.e / k; o.n += b.n / k; o.u += b.u / k; });
    let neshoda = 0;
    body.forEach(function (b) { b.odchylka = Math.hypot(b.e - o.e, b.n - o.n, b.u - o.u); neshoda = Math.max(neshoda, b.odchylka); });
    const cyklus = this.ramec(naId).koren === odId;
    return { od: odId, na: naId, body: body, oprava: o, velikost: Math.hypot(o.e, o.n, o.u), neshoda: neshoda,
             velka: neshoda > PRAH_NESHODA, malo: k < 2, cyklus: cyklus };
  };

  Jadro.prototype.ulozNavazani = function (navrh, ted) {
    const z = this.zakladna(navrh.od);
    if (!z || !this.zakladna(navrh.na)) return { ok: false, duvod: 'Základna neexistuje.' };
    if (navrh.malo) return { ok: false, duvod: 'K navázání jsou potřeba aspoň 2 společné body.' };
    if (navrh.cyklus) return { ok: false, duvod: 'Základna ' + navrh.na + ' je už navázaná na ' + navrh.od + '.' };
    z.navazani = { na: navrh.na, e: navrh.oprava.e, n: navrh.oprava.n, u: navrh.oprava.u, bodu: navrh.body.length,
                   neshoda: navrh.neshoda, cas: new Date(ted).toISOString(), zdroj: 'spolecne_body' };
    this.uloz('zakladny', z);
    return { ok: true };
  };

  Jadro.prototype.zrusNavazani = function (id) {
    const z = this.zakladna(id);
    if (!z || !z.navazani) return;
    z.navazani = null;
    this.uloz('zakladny', z);
  };

  // Jak dlouho jeste data v zarizeni zustanou. Pocita se od posledniho mereni (bez mereni od posledniho potvrzeni zakladny),
  // pripadne od odkladu, ktery uzivatel potvrdil. Jadro samo nic nemaze, jen hlasi stav.
  Jadro.prototype.uchovani = function (ted) {
    let posl = 0;
    this.mereni.forEach(function (m) { posl = Math.max(posl, Date.parse(m.cas) || 0); });
    if (!posl) this.zakladny.forEach(function (z) { posl = Math.max(posl, Date.parse(z.potvrzena) || 0); });
    if (!posl) return { prazdno: true, vyprselo: false, zbyvaDni: null, posledni: null };
    const od = Math.max(posl, this.meta.odklad ? Date.parse(this.meta.odklad) || 0 : 0), zbyva = od + DOBA_UCHOVANI - ted;
    return { prazdno: false, vyprselo: zbyva <= 0, zbyvaDni: Math.max(0, Math.ceil(zbyva / 86400000)), posledni: new Date(posl).toISOString() };
  };
  Jadro.prototype.odlozSmazani = function (ted) {
    this.meta.odklad = new Date(ted).toISOString();
    this.uloz('meta', this.meta);
  };

  // Vzdalenost roveru od aktualni zakladny v metrech, nebo null.
  Jadro.prototype.vzdalenostOdZakladny = function () {
    const z = this.aktualni(), g = this.gga;
    if (!z || !g || g.lat === null || g.vyskaEl === null) return null;
    return geo.vzdalenost(z, geo.geoNaEcef(g.lat, g.lon, g.vyskaEl));
  };

  const api = { Jadro: Jadro, DOBA_UCHOVANI: DOBA_UCHOVANI, PRAH_POSUN: PRAH_POSUN, PRAH_NESHODA: PRAH_NESHODA, PRAH_OVERENI: PRAH_OVERENI, PRAH_ZAKLADNA: PRAH_ZAKLADNA, DOBA_PRUMERU: DOBA_PRUMERU, MIN_VZORKU: MIN_VZORKU, STARI_DAT: STARI_DAT };
  root.RTK = root.RTK || {};
  root.RTK.jadro = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
