// Jadro aplikace: rozpoznani zakladny, potvrzovani, prumerovani bodu, prideleni ID.
// Nesaha na prohlizec ani na uloziste; cas dostava zvenku. Testuje se v Node.
// Zakladna se nikdy nezaklada sama: nova i znama se potvrzuje, do te doby je mereni zastavene.
// Dale: kvalita mereni (odhad presnosti, hranice, mereni bez fixu), obrana proti falesnemu fixu (useky, kontrolni mereni),
// neprime zamereni z delek odectenych z pasma, kody bodu, linie a plochy, mereni v mape, zaznam trasy, cile vytyceni.
(function (root) {
  'use strict';
  const uzel = typeof require !== 'undefined';
  const geo = uzel ? require('./geo.js') : root.RTK.geo;
  const kody = uzel ? require('./kody.js') : root.RTK.kody;
  const vypocty = uzel ? require('./vypocty.js') : root.RTK.vypocty;
  const delky = uzel ? require('./delky.js') : root.RTK.delky;
  const vytyceni = uzel ? require('./vytyceni.js') : root.RTK.vytyceni;

  const PRAH_ZAKLADNA = 0.02;   // m: vetsi rozdil polohy = jina zakladna
  const DOBA_PRUMERU = 15000;   // ms
  const MIN_VZORKU = 25;        // nejmene vzorku s fixem (5 s), jinak se bod neulozi
  const STARI_DAT = 2000;       // ms: starsi poloha se bere jako vypadek dat
  const KVALITA_FIX = 4;
  const DOBA_UCHOVANI = 7 * 86400000;   // ms: tak dlouho po poslednim mereni zustavaji data v zarizeni
  const PRAH_OVERENI = 0.01;    // m: shoda vysilane polohy s polohou odeslanou zakladne
  const PRAH_POSUN = 0.10;      // m: posun pri znovuzamereni, na ktery aplikace upozorni
  const PRAH_NESHODA = 0.03;    // m: neshoda spolecnych bodu pri navazani zakladen
  const STARI_ODHADU = 3000;    // ms: starsi odhad presnosti nebo souhrn druzic se bere jako neznamy
  const STARI_ZAKLADNY = 15000; // ms: rover posila polohu zakladny po 5 s, dokud prijima korekce; starsi = korekce nechodi
  const VZORKU_ZA_S = 5;        // rover posila 5 poloh za sekundu
  const PRAH_USEKU = 0.05;      // m: vetsi rozdil polohy pred vypadkem fixu a po nem = jeden z fixu je nejspis falesny
  const PRAH_USEKU_V = 0.10;    // m: totez pro vysku; ta z druzic kolisa zhruba dvakrat vic nez poloha
  const NEJDELE = 300000;       // ms: tak dlouho mereni nejvys ceka, az se sejde dost vzorku s fixem
  const KONTROLA_PO = 3600000;  // ms: kontrolni mereni je nezavisle nejdriv po hodine, kdy druzice stoji jinak
  const KLEPNUTI = 5;           // bodu displeje: odhad, jak presne jde misto v mape oznacit klepnutim nebo posunutim znacky
  const CHYBA_SNIMKU = 0.3;     // m: stredni polohova chyba leteckeho snimku CUZK u zeme (CUZK uvadi od roku 2014 mene nez 0,30 m)
  const CHYBA_ZAKLADNY = 1;     // m: absolutni poloha zakladny bez znameho bodu; o tolik muzou byt zamerene body proti mape vsechny stejne posunute
  const ULOZENI_TRASY = 10000;  // ms: rozpracovana trasa se zapisuje nejpozdeji po teto dobe
  // Nastaveni mereni (patri k projektu). Hranice v metrech, doba v sekundach.
  const NASTAVENI = { hranH: 0.03, hranV: 0.05, doba: DOBA_PRUMERU / 1000, pdopMax: 4, bezFixu: false, kontrola: true };
  const ROZSAHY = { hranH: [0.01, 1], hranV: [0.01, 1], doba: [1, 120], pdopMax: [1, 10] };
  const NASTAVENI_TRASY = { vzdalenost: 1, cas: 0, hranH: 0.05, jenFix: true };
  const ROZSAHY_TRASY = { vzdalenost: [0.1, 100], cas: [1, 60], hranH: [0.01, 1] };
  const KVALITY = { 4: 'fix', 5: 'float', 2: 'dgps' };      // ostatni kvality s polohou = 'bez korekci'
  const PORADI_KVALIT = ['fix', 'float', 'dgps', 'bez korekci'];

  function nazevKvality(k) { return KVALITY[k] || 'bez korekci'; }
  // Nejmene vyhovujicich vzorku: tretina doby prumerovani; pri 1 s staci jeden (rychle mereni).
  function minVzorku(doba) { return doba <= 1 ? 1 : Math.ceil(doba * VZORKU_ZA_S / 3); }
  function vRozsahu(v, r) { return typeof v === 'number' && isFinite(v) && v >= r[0] && v <= r[1]; }
  // Mereni, na kterem smi stavet dalsi vypocet: primo zmerene s fixem, jehoz useky se shoduji. Bod z delek pasmem jim neni.
  function spolehlive(m) { return !m.bezFixu && !m.usekyNesedi && !m.neprimo; }
  function soucet(v, o) { return typeof v === 'number' ? v + o : null; }       // vyska bodu z delek muze chybet
  // Odhad chyby mista oznaceneho v mape (m) pri priblizeni zoom: klepnuti na displej a chyba snimku. Dlazdice jsou v rade Web Mercator po 256 bodech.
  function presnostMista(sirka, zoom) {
    return Math.hypot(KLEPNUTI * 2 * Math.PI * 6378137 / 256 * Math.cos(sirka * Math.PI / 180) / Math.pow(2, zoom), CHYBA_SNIMKU);
  }
  // Kolik desetinnych mist ma u vysledku smysl ukazat, kdyz je jeho odhad chyby presnost (null = odhad neni, zamerene body).
  function desetin(presnost) { return presnost === null || presnost < 0.1 ? 2 : presnost < 2 ? 1 : 0; }
  // U chyby od 100 (m nebo m2) zaokrouhli vysledek na rad druhe platne cislice chyby: 974 669 pri chybe 72 728 je 975 000.
  function zaokrouhli(v, presnost) {
    const k = presnost !== null && presnost >= 100 ? Math.pow(10, Math.floor(Math.log10(presnost)) - 1) : 0;
    return k ? Math.round(v / k) * k : v;
  }
  const NESEDI = 'Poloha se po výpadku fixu změnila. Změř bod znovu, nebo uložení výslovně potvrď.';
  const NESEDI_DELKY = 'Délky se rozcházejí. Oprav je, nebo uložení výslovně potvrď.';

  // stav = { zakladny: [], body: [], mereni: [], meta: { aktualniZakladna, dalsiBod, dalsiZakladna } }
  // uloz(sklad, objekt) se vola pri kazde zmene, ktera ma prezit zavreni aplikace.
  function Jadro(stav, uloz) {
    stav = stav || {};
    this.zakladny = stav.zakladny || [];
    this.body = stav.body || [];
    this.mereni = stav.mereni || [];
    this.utvary = stav.utvary || [];
    this.trasy = stav.trasy || [];
    this.cile = stav.cile || [];
    this.meta = Object.assign({ klic: 'meta', aktualniZakladna: null, dalsiBod: 1, dalsiZakladna: 1, vyskaVytycky: 0,
                                dalsiLinie: 1, dalsiPlocha: 1, dalsiTrasa: 1, dalsiCil: 1 }, stav.meta || {});
    this.mereni.forEach(function (m) { if (!m.klic) m.klic = m.id + '@' + m.cas; });
    this.uloz = uloz || function () {};
    this.epe = null;            // posledni odhad presnosti { h, v, zdroj, cas }
    this.sats = null;           // posledni souhrn druzic z $PSATS + cas
    this.obloha = null;         // posledni uplny seznam druzic z $PSKY { cas, druzice }
    this.oblohaCast = null;
    this.zaznam = null;         // probihajici zaznam trasy
    // zaznam trasy, ktery prerusilo zavreni aplikace, se uzavre
    this.trasy.forEach(function (t) { if (t.stav !== 'hotovo') { t.stav = 'hotovo'; t.preruseno = true; } });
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
      if (p && !p.konec) this.vzorek(p, z, ted);
      if (this.zaznam) this.vrchol(z, ted);
    } else if (z.typ === 'PBASE') {
      this.vysilana = { x: z.x, y: z.y, z: z.z };
      this.casVysilane = ted;
      this.vyhodnotZakladnu(ted);
    } else if (z.typ === 'EPE') {
      // odhad z vety GST je jen nahrada: dokud chodi PQTMEPE, ma prednost
      if (z.zdroj === 'GST' && this.epe && this.epe.zdroj === 'EPE' && ted - this.epe.cas <= STARI_ODHADU) return;
      this.epe = { h: z.h, v: z.v, zdroj: z.zdroj, cas: ted };
    } else if (z.typ === 'SATS') {
      this.sats = Object.assign({}, z, { cas: ted });
    } else if (z.typ === 'SKY') {
      if (z.i === 1) this.oblohaCast = [];
      if (!this.oblohaCast) return;
      this.oblohaCast = this.oblohaCast.concat(z.druzice);
      if (z.i >= z.n) { this.obloha = { cas: ted, druzice: this.oblohaCast }; this.oblohaCast = null; }
    }
  };

  // Aktualni odhad presnosti { h, v } v metrech, nebo null, kdyz ho rover neposila nebo je stary.
  Jadro.prototype.presnost = function (ted) { const e = this.epe; return e && ted - e.cas <= STARI_ODHADU ? e : null; };
  Jadro.prototype.druzice = function (ted) { const s = this.sats; return s && ted - s.cas <= STARI_ODHADU ? s : null; };

  // Dostava rover korekce ze zakladny? Polohu zakladny cte z korekci samotnych, takze nezavisi na tom, jestli je modul umi pouzit.
  // Rozlisi vypadek radia (false) od stavu, kdy korekce chodi, ale rover ma malo druzic (true).
  Jadro.prototype.korekceChodi = function (ted) { return !!this.vysilana && ted - this.casVysilane <= STARI_ZAKLADNY; };

  // ---------- nastaveni mereni (patri k projektu, prenasi se zalohou)
  Jadro.prototype.nastaveni = function () { return Object.assign({}, NASTAVENI, this.meta.nastaveni || {}); };
  Jadro.prototype.nastav = function (zmeny) {
    const n = this.nastaveni(), nazvy = { hranH: 'Vodorovná hranice', hranV: 'Svislá hranice', doba: 'Doba průměrování', pdopMax: 'Nejvyšší PDOP' };
    for (const k in ROZSAHY) {
      if (zmeny[k] === undefined) continue;
      if (!vRozsahu(zmeny[k], ROZSAHY[k])) return { ok: false, duvod: nazvy[k] + ' je mimo povolený rozsah.' };
      n[k] = zmeny[k];
    }
    if (zmeny.bezFixu !== undefined) n.bezFixu = !!zmeny.bezFixu;
    if (zmeny.kontrola !== undefined) n.kontrola = !!zmeny.kontrola;
    this.meta.nastaveni = n;
    this.uloz('meta', this.meta);
    return { ok: true };
  };

  // Zaradi nebo vyradi jednu polohu z probihajiciho prumeru. Po vypadku fixu nebo dat zacina novy usek;
  // vyrazeni pro slabou presnost nebo PDOP usek neukonci, fix pri nem trva.
  Jadro.prototype.vzorek = function (p, z, ted) {
    const fix = z.kvalita === KVALITA_FIX;
    if (!fix || ted - p.posledni > STARI_DAT) p.prerus = true;
    p.posledni = ted;
    if (z.lat === null || z.vyskaEl === null || z.kvalita === 0) { p.vyrazeno.fix++; return; }
    const e = this.presnost(ted), s = this.druzice(ted);
    if (!p.bezFixu) {
      if (!fix) { p.vyrazeno.fix++; return; }
      if (e && (e.h > p.hranH || e.v > p.hranV)) { p.vyrazeno.presnost++; return; }
      if (s && s.pdop !== null && s.pdop > p.pdopMax) { p.vyrazeno.pdop++; return; }
    }
    if (fix && p.prerus) { if (p.vzorky.length) p.usek++; p.prerus = false; }
    p.dobry = ted;
    p.vzorky.push({ lat: z.lat, lon: z.lon, el: z.vyskaEl, nm: z.vyskaNm, k: nazevKvality(z.kvalita), h: e ? e.h : null, v: e ? e.v : null,
                    pdop: s ? s.pdop : null, druzic: s ? s.pouzitych : z.druzice, usek: p.usek });
  };

  // Po navratu fixu muze rover naskocit o decimetry vedle (falesny fix) a sam to nepozna. Prumer kazdeho useku se proto
  // porovna s prumerem nejdelsiho. Vrati { useku, h, v, nesedi }: nejvetsi rozdil vodorovne a ve vysce v metrech, u jedineho useku null.
  function porovnaniUseku(vzorky) {
    const u = [];
    vzorky.forEach(function (x) {
      const a = u[x.usek] || (u[x.usek] = { n: 0, lat: 0, lon: 0, el: 0 });
      a.n++; a.lat += x.lat; a.lon += x.lon; a.el += x.el;
    });
    if (u.length < 2) return { useku: u.length, h: null, v: null, nesedi: false };
    const hl = u.reduce(function (a, b) { return b.n > a.n ? b : a; }), m = geo.metryNaStupen(hl.lat / hl.n);
    let h = 0, v = 0;
    u.forEach(function (a) {
      h = Math.max(h, Math.hypot((a.lat / a.n - hl.lat / hl.n) * m.sever, (a.lon / a.n - hl.lon / hl.n) * m.vychod));
      v = Math.max(v, Math.abs(a.el / a.n - hl.el / hl.n));
    });
    return { useku: u.length, h: h, v: v, nesedi: h > PRAH_USEKU || v > PRAH_USEKU_V };
  }

  // Porovna vysilanou polohu s aktualni zakladnou. Nikdy nic nezaklada, jen pripravi navrh.
  Jadro.prototype.vyhodnotZakladnu = function (ted) {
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
    if (this.zaznam && !this.zaznam.pauza) this.pozastavTrasu(ted || this.casGga, 'Základna se změnila. Záznam je pozastavený, dokud nerozhodneš o základně.');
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
    if (this.gga.kvalita !== KVALITA_FIX) {
      // mereni bez fixu jde jen se zapnutym nastavenim a po vyslovnem potvrzeni (zacniPrumer s volby.bezFixu)
      const lze = this.nastaveni().bezFixu && this.gga.kvalita > 0 && this.gga.lat !== null && this.gga.vyskaEl !== null;
      return { ok: false, bezFixu: lze, duvod: lze ? 'Bez RTK fixu jde bod zaměřit jen po potvrzení.' : 'Bod jde zaměřit jen s RTK fixem.' };
    }
    return { ok: true, duvod: '' };
  };

  // volby.bod = ID existujiciho bodu (znovuzamereni); volby.ucel = 'znamy' (zamereni znameho bodu, neuklada se);
  // volby.bezFixu = true: uzivatel potvrdil mereni bez fixu; volby.cil = odkaz na cil vytyceni (viz cilNavigace)
  Jadro.prototype.zacniPrumer = function (ted, volby) {
    volby = volby || {};
    const mm = this.muzeMerit(ted), n = this.nastaveni();
    const bezFixu = !mm.ok && mm.bezFixu === true && volby.bezFixu === true && volby.ucel !== 'znamy';
    if (!mm.ok && !bezFixu) return false;
    if (volby.bod && !this.bod(volby.bod)) return false;
    this.prumer = { start: ted, konec: 0, vzorky: [], zakladna: this.meta.aktualniZakladna, vysledek: null, chyba: '',
                    bod: volby.bod || null, ucel: volby.ucel || 'bod', porovnani: null, cil: volby.cil || null,
                    bezFixu: bezFixu, doba: n.doba * 1000, minVzorku: bezFixu ? 1 : minVzorku(n.doba),
                    cilVzorku: bezFixu ? 0 : Math.round(n.doba * VZORKU_ZA_S),     // mereni s fixem trva, dokud jich tolik nema
                    usek: 0, prerus: false, posledni: ted, dobry: ted, kontrola: null,
                    hranH: n.hranH, hranV: n.hranV, pdopMax: n.pdopMax, vyrazeno: { fix: 0, presnost: 0, pdop: 0 } };
    return true;
  };

  // Zacne mereni znovu se stejnymi volbami. Kdyz to ted nejde (treba zrovna chybi fix), necha dosavadni mereni byt a vrati duvod.
  Jadro.prototype.opakujPrumer = function (ted) {
    const p = this.prumer;
    if (!p) return { ok: false, duvod: 'Není co opakovat.' };
    this.prumer = null;
    const mm = this.muzeMerit(ted);
    if (this.zacniPrumer(ted, { bod: p.bod, ucel: p.ucel, bezFixu: p.bezFixu, cil: p.cil })) return { ok: true, duvod: '' };
    this.prumer = p;
    return { ok: false, duvod: mm.duvod };
  };

  // Text o vyrazenych vzorcich: "vyřazeno 12 ze 75 (slabá přesnost 12)", nebo '' kdyz nic.
  function textVyrazeno(p) {
    const v = p.vyrazeno, n = v.fix + v.presnost + v.pdop, c = [];
    if (!n) return '';
    if (v.fix) c.push('bez fixu ' + v.fix);
    if (v.presnost) c.push('slabá přesnost ' + v.presnost);
    if (v.pdop) c.push('vysoké PDOP ' + v.pdop);
    return 'vyřazeno ' + n + ' ze ' + (n + p.vzorky.length) + ' (' + c.join(', ') + ')';
  }
  Jadro.prototype.textVyrazeno = function () { return this.prumer ? textVyrazeno(this.prumer) : ''; };

  Jadro.prototype.zrusPrumer = function (duvod) {
    if (!this.prumer) return;
    this.prumer.konec = this.prumer.konec || 1;
    this.prumer.vysledek = null;
    this.prumer.chyba = duvod || 'Měření zrušeno.';
  };

  Jadro.prototype.zahodPrumer = function () { this.prumer = null; };

  // Vola se pravidelne; prubezne zapisuje rozpracovanou trasu a uzavira prumer: po nastavene dobe, kdyz je dost vzorku s fixem,
  // jinak ceka dal, nejdele NEJDELE.
  Jadro.prototype.tik = function (ted) {
    const zz = this.zaznam;
    if (zz && zz.zmena && ted - zz.ulozeno >= ULOZENI_TRASY) { zz.zmena = false; zz.ulozeno = ted; this.uloz('trasy', zz.trasa); }
    const p = this.prumer;
    if (!p || p.konec) return;
    const trva = ted - p.start;
    if (trva >= p.doba && (p.vzorky.length >= p.cilVzorku || trva >= NEJDELE)) this.uzavriPrumer(ted);
  };

  // Mereni, ktere po nastavene dobe jeste ceka na dalsi vzorky, jde ukoncit rucne, kdyz jich ma aspon nejmensi pocet.
  Jadro.prototype.lzeDokoncit = function (ted) {
    const p = this.prumer;
    return !!p && !p.konec && ted - p.start >= p.doba && p.vzorky.length >= p.minVzorku;
  };
  Jadro.prototype.dokonciPrumer = function (ted) {
    if (!this.lzeDokoncit(ted)) return false;
    this.uzavriPrumer(ted);
    return true;
  };

  // Spocita vysledek z dosavadnich vzorku, nebo zapise duvod, proc nejde.
  Jadro.prototype.uzavriPrumer = function (ted) {
    const p = this.prumer, n = p.vzorky.length;
    p.konec = ted;
    if (n < p.minVzorku) {
      const vyr = textVyrazeno(p);
      p.chyba = (p.bezFixu ? 'Rover během měření neposlal žádnou polohu.'
        : 'Ani za ' + NEJDELE / 60000 + ' minut se nesešlo dost vzorků s RTK fixem (' + n + ' z nejméně ' + p.minVzorku + ').') +
        (vyr ? ' Celkem ' + vyr + '.' : '') + ' Zkus to znovu.';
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
    // odhad presnosti z modulu: prumer a nejhorsi hodnota za dobu prumerovani; null, kdyz ho rover neposilal
    let sh = 0, sv = 0, ne = 0, mh = null, mv = null, pdop = null, druzic = null, kval = 0;
    p.vzorky.forEach(function (v) {
      if (v.h !== null) { sh += v.h; sv += v.v; ne++; mh = Math.max(mh === null ? 0 : mh, v.h); mv = Math.max(mv === null ? 0 : mv, v.v); }
      if (v.pdop !== null && v.pdop !== undefined) pdop = Math.max(pdop === null ? 0 : pdop, v.pdop);
      if (v.druzic !== null && v.druzic !== undefined) druzic = Math.min(druzic === null ? 999 : druzic, v.druzic);
      kval = Math.max(kval, PORADI_KVALIT.indexOf(v.k));
    });
    const vyr = p.vyrazeno.fix + p.vyrazeno.presnost + p.vyrazeno.pdop;
    const us = kval === 0 ? porovnaniUseku(p.vzorky) : { useku: null, h: null, v: null, nesedi: false };    // useky maji smysl jen u fixu
    p.vysledek = { sirka: lat, delka: lon, vyskaEl: el - tyc, vyskaNm: nm - tyc, vyskaVytycky: tyc, vzorku: n,
                   rozptylPoloha: Math.sqrt(vh / n), rozptylVyska: Math.sqrt(vv / n),
                   odZakladny: this.vzdalenostOdZakladny(),
                   presnostH: ne ? sh / ne : null, presnostV: ne ? sv / ne : null, presnostHMax: mh, presnostVMax: mv,
                   pdopMax: pdop, druzicMin: druzic, kvalita: PORADI_KVALIT[kval], bezFixu: kval > 0,
                   doba: Math.round((ted - p.start) / 100) / 10, vyrazeno: vyr,
                   useku: us.useku, rozdilUseku: us.h, rozdilUsekuV: us.v, usekyNesedi: us.nesedi };
    if (p.bod) {
      p.porovnani = this.porovnej(p.bod, p.vysledek, p.zakladna);
      p.kontrola = this.nezavislaKontrola(p.bod, Object.assign({ zakladna: p.zakladna }, p.vysledek), ted);
    }
    if (p.cil) p.odchylka = this.odchylkaOdCile(p.cil, p.vysledek, p.zakladna);
  };

  Jadro.prototype.podilPrumeru = function (ted) {
    const p = this.prumer;
    if (!p) return 0;
    return p.konec ? 1 : Math.min(1, (ted - p.start) / p.doba, p.cilVzorku ? p.vzorky.length / p.cilVzorku : 1);
  };
  // Kolik sekund mereni jeste nejmin potrva; dokud neprichazeji dobre polohy, cislo stoji.
  Jadro.prototype.zbyvaPrumeru = function (ted) {
    const p = this.prumer;
    return !p || p.konec ? 0 : Math.max(0, Math.ceil((p.doba - (ted - p.start)) / 1000), Math.ceil((p.cilVzorku - p.vzorky.length) / VZORKU_ZA_S));
  };
  // Prubeh mereni pro obrazovku, nebo null, kdyz zadne nebezi. ceka = posledni sekundu neprisla pouzitelna poloha;
  // prodlouzeno = nastavena doba uz uplynula; nejdele = kolik sekund zbyva do nejdelsi doby.
  Jadro.prototype.prubeh = function (ted) {
    const p = this.prumer;
    if (!p || p.konec) return null;
    return { vzorku: p.vzorky.length, cil: p.cilVzorku, zbyva: this.zbyvaPrumeru(ted), ceka: ted - p.dobry > 1000, prodlouzeno: ted - p.start >= p.doba,
             nejdele: Math.max(0, Math.ceil((NEJDELE - (ted - p.start)) / 1000)), lzeDokoncit: this.lzeDokoncit(ted),
             useky: p.bezFixu ? null : porovnaniUseku(p.vzorky) };
  };

  // Proc dokoncene mereni zatim nejde ulozit, nebo ''. Bod z delek se vztahuje k zakladne svych pomocnych bodu, ne k te prave vysilane;
  // dokud ale uzivatel nerozhodl o nove zakladne, nedostane ID ani on.
  Jadro.prototype.braniUlozeni = function (volby) {
    const p = this.prumer, v = p.vysledek, potvrzeno = !!volby && volby.presRozdil === true;
    if (v.neprimo ? this.stavZakladny === 'ceka' : this.stavZakladny !== 'ok' || this.meta.aktualniZakladna !== p.zakladna)
      return v.neprimo ? 'Nejdřív rozhodni o základně.' : 'Základna se změnila, bod zaměř znovu.';
    if (v.usekyNesedi && !potvrzeno) return NESEDI;
    if (v.neprimo && v.neprimo.nesedi && !potvrzeno) return NESEDI_DELKY;
    return '';
  };

  // Ulozi dokonceny prumer jako novy bod. Vrati { ok, id } nebo { ok: false, duvod }.
  // volby: { kod, hodnoty } = typ bodu a hodnoty jeho poli; utvar = ID linie nebo plochy, na jejiz konec se bod pripoji, nebo 'novy';
  // presRozdil = true: uzivatel potvrdil ulozeni, i kdyz se useky mereni nebo delky pasmem neshoduji.
  Jadro.prototype.ulozBod = function (popisek, poznamka, ted, volby) {
    const p = this.prumer;
    volby = volby || {};
    if (!p || !p.vysledek || p.bod || p.ucel !== 'bod') return { ok: false, duvod: 'Není co uložit.' };
    popisek = (popisek || '').trim();
    if (!popisek) return { ok: false, duvod: 'Vyplň popisek bodu.' };
    const brani = this.braniUlozeni(volby);
    if (brani) return { ok: false, duvod: brani };
    let kod = null, hodnoty = {};
    if (volby.kod) {
      kod = this.kod(volby.kod);
      if (!kod) return { ok: false, duvod: 'Kód bodu neexistuje.' };
      const k = kody.kontrola(kod, volby.hodnoty);
      if (!k.ok) return k;
      hodnoty = k.hodnoty;
    }
    if (volby.utvar && volby.utvar !== 'novy' && !this.utvar(volby.utvar)) return { ok: false, duvod: 'Linie nebo plocha neexistuje.' };
    const cas = new Date(ted).toISOString();
    const bod = { id: 'P' + this.meta.dalsiBod, cislo: this.meta.dalsiBod, popisek: popisek,
                  poznamka: (poznamka || '').trim(), vytvoren: cas, kod: kod ? kod.id : null, hodnoty: hodnoty };
    const mer = Object.assign({ id: bod.id + '_' + p.zakladna, bod: bod.id, zakladna: p.zakladna, cas: cas, platne: true }, p.vysledek);
    mer.klic = mer.id + '@' + cas;
    if (p.cil && p.odchylka) bod.vytyceni = Object.assign({ cil: p.cil.id, nazev: p.odchylka.nazev }, { e: p.odchylka.e, n: p.odchylka.n, u: p.odchylka.u, vodorovne: p.odchylka.vodorovne });
    this.body.push(bod);
    this.mereni.push(mer);
    this.meta.dalsiBod++;
    if (kod) this.meta.posledniKody = [kod.id].concat((this.meta.posledniKody || []).filter(function (x) { return x !== kod.id; })).slice(0, 4);
    this.prumer = null;
    this.uloz('body', bod);
    this.uloz('mereni', mer);
    this.uloz('meta', this.meta);
    if (bod.vytyceni) {
      const c = this.cil(bod.vytyceni.cil);
      if (c) { c.stav = 'vytyceno'; c.bod = bod.id; this.uloz('cile', c); }
    }
    let utvar = null;
    if (volby.utvar === 'novy') {
      const u = this.zalozUtvar(kod && kod.geometrie === 'plocha' ? 'plocha' : 'linie', [bod.id], '', kod ? kod.id : null);
      if (u.ok) utvar = u.id;
    } else if (volby.utvar) { this.pridejDoUtvaru(volby.utvar, bod.id); utvar = volby.utvar; }
    return { ok: true, id: mer.id, bod: bod.id, utvar: utvar };
  };

  Jadro.prototype.bod = function (id) { return this.body.find(function (b) { return b.id === id; }) || null; };
  Jadro.prototype.zakladna = function (id) { return this.zakladny.find(function (z) { return z.id === id; }) || null; };
  Jadro.prototype.mereniBodu = function (id) {
    return this.mereni.filter(function (m) { return m.bod === id; }).sort(function (a, b) { return a.cas < b.cas ? 1 : -1; });
  };
  Jadro.prototype.platne = function (id) { return this.mereni.find(function (m) { return m.bod === id && m.platne; }) || null; };

  // volby: { kod, hodnoty } zmeni typ bodu a hodnoty poli (bez volby se nemeni)
  Jadro.prototype.upravBod = function (id, popisek, poznamka, volby) {
    const b = this.bod(id);
    popisek = (popisek || '').trim();
    if (!b) return { ok: false, duvod: 'Bod neexistuje.' };
    if (!popisek) return { ok: false, duvod: 'Vyplň popisek bodu.' };
    if (volby && volby.kod !== undefined) {
      if (volby.kod === null || volby.kod === '') { b.kod = null; }
      else {
        const kod = this.kod(volby.kod);
        if (!kod) return { ok: false, duvod: 'Kód bodu neexistuje.' };
        const k = kody.kontrola(kod, volby.hodnoty, b.hodnoty);
        if (!k.ok) return k;
        b.kod = kod.id; b.hodnoty = k.hodnoty;
      }
    }
    b.popisek = popisek;
    b.poznamka = (poznamka || '').trim();
    this.uloz('body', b);
    return { ok: true };
  };

  // Soucet oprav z navazani: do jake zakladny (koren) a o kolik metru se maji posunout body dane zakladny.
  // spolecne = v rade je navazani spoctene ze spolecnych bodu.
  Jadro.prototype.ramec = function (id) {
    let e = 0, n = 0, u = 0, z = this.zakladna(id), kroku = 0, spolecne = false;
    while (z && z.navazani && kroku++ < 20) {
      e += z.navazani.e; n += z.navazani.n; u += z.navazani.u;
      spolecne = spolecne || z.navazani.zdroj === 'spolecne_body';
      z = this.zakladna(z.navazani.na);
    }
    return { koren: z ? z.id : id, e: e, n: n, u: u, spolecne: spolecne };
  };

  // Souradnice mereni po oprave z navazani zakladen. Namerene hodnoty se nemeni.
  Jadro.prototype.opravene = function (m) {
    const r = this.ramec(m.zakladna), g = geo.posunGeo(m.sirka, m.delka, 0, r.e, r.n, r.u);
    return { sirka: g.lat, delka: g.lon, vyskaEl: soucet(m.vyskaEl, r.u), vyskaNm: soucet(m.vyskaNm, r.u), ramec: r.koren,
             opraveno: r.koren !== m.zakladna, e: r.e, n: r.n, u: r.u };
  };

  // Rozdil poloh dvou mereni po oprave z navazani zakladen: o kolik lezi b na vychod, sever a vys nez a (dVyska null bez vysky).
  Jadro.prototype.rozdilMereni = function (a, b) {
    const x = this.opravene(a), y = this.opravene(b), m = geo.metryNaStupen(x.sirka);
    const dn = (y.sirka - x.sirka) * m.sever, de = (y.delka - x.delka) * m.vychod;
    return { e: de, n: dn, vodorovne: Math.hypot(dn, de), dVyska: x.vyskaEl === null ? null : soucet(y.vyskaEl, -x.vyskaEl), stejnyRamec: x.ramec === y.ramec };
  };

  // Posun noveho vysledku proti platnemu mereni bodu.
  Jadro.prototype.porovnej = function (bodId, vysledek, zakladnaId) {
    const stare = this.platne(bodId);
    if (!stare) return null;
    const r = this.rozdilMereni(stare, Object.assign({ zakladna: zakladnaId }, vysledek)), jina = stare.zakladna !== zakladnaId;
    let az = Math.atan2(r.e, r.n) * 180 / Math.PI;
    if (az < 0) az += 360;
    return { vuci: stare.id, vodorovne: r.vodorovne, azimut: az, dVyska: r.dVyska, e: r.e, n: r.n,
             jinaZakladna: jina, navazano: !jina || r.stejnyRamec, velky: r.vodorovne > PRAH_POSUN };
  };

  // ---------- kontrolni mereni
  // Kdyz je cele mereni v jednom falesnem fixu, uvnitr mereni to poznat nejde. Odhali to az druhe mereni po hodine nebo pozdeji.
  // Zakladny se daji porovnat, kdyz jsou stejne nebo svazane jinak nez pres spolecne body: takove navazani by rozdil,
  // ktery ma kontrola odhalit, samo zmensilo.
  Jadro.prototype.srovnatelne = function (a, b) {
    if (a === b) return true;
    const x = this.ramec(a), y = this.ramec(b);
    return x.koren === y.koren && !x.spolecne && !y.spolecne;
  };
  // Najde v historii bodu mereni, ktere nezavisle kontroluje mereni x z casu cas (ms). Shodne ma prednost, jinak nejblizsi.
  // Vrati { id, cas, odstup (ms), vodorovne, dVyska, sedi }, nebo null.
  Jadro.prototype.nezavislaKontrola = function (bodId, x, cas) {
    const ja = this;
    let nej = null;
    if (!spolehlive(x)) return null;
    this.mereni.forEach(function (m) {
      if (m.bod !== bodId || m === x || !spolehlive(m)) return;
      const odstup = Math.abs(Date.parse(m.cas) - cas);
      if (!(odstup >= KONTROLA_PO) || !ja.srovnatelne(m.zakladna, x.zakladna)) return;
      const r = ja.rozdilMereni(m, x), sedi = r.vodorovne <= PRAH_USEKU && Math.abs(r.dVyska) <= PRAH_USEKU_V;
      if (!nej || (sedi && !nej.sedi) || (sedi === nej.sedi && r.vodorovne < nej.vodorovne))
        nej = { id: m.id, cas: m.cas, odstup: odstup, vodorovne: r.vodorovne, dVyska: r.dVyska, sedi: sedi };
    });
    return nej;
  };
  // Stav bodu: 'overeno' | 'nesedi' | 'zkontrolovat' (hodina uplynula) | 'ceka' (jeste neuplynula) |
  // '' (bod bez fixu, vrchol trasy nebo bod z delek pasmem: kontrola nema smysl). od = cas (ms), od ktereho kontrola plati.
  Jadro.prototype.kontrolaBodu = function (id, ted) {
    const b = this.bod(id), x = this.platne(id);
    if (!b || !x || b.zTrasy || x.bezFixu || x.neprimo) return { stav: '', od: null, kontrola: null };
    const cas = Date.parse(x.cas), k = this.nezavislaKontrola(id, x, cas);
    return { stav: k ? (k.sedi ? 'overeno' : 'nesedi') : ted - cas >= KONTROLA_PO ? 'zkontrolovat' : 'ceka', od: cas + KONTROLA_PO, kontrola: k };
  };
  // Body, ktere jde s aktualni zakladnou zkontrolovat a jeste overene nejsou, nejblizsi k roveru napred.
  Jadro.prototype.keKontrole = function (ted) {
    const ja = this, r = this.polohaRoveru(ted), z = this.meta.aktualniZakladna;
    return this.body.map(function (b) { return { id: b.id, popisek: b.popisek, stav: ja.kontrolaBodu(b.id, ted).stav, vzdalenost: null }; })
      .filter(function (x) { return (x.stav === 'zkontrolovat' || x.stav === 'nesedi') && ja.srovnatelne(ja.platne(x.id).zakladna, z); })
      .map(function (x) { if (r) x.vzdalenost = vypocty.mezi(r, ja.polohaBodu(x.id)).vodorovne; return x; })
      .sort(function (a, b) { return a.vzdalenost === null ? 0 : a.vzdalenost - b.vzdalenost; });
  };

  // Ulozi dokoncene znovuzamereni jako platne mereni bodu; dosavadni platne jde do historie. volby.presRozdil viz ulozBod.
  Jadro.prototype.ulozZnovu = function (ted, volby) {
    const p = this.prumer, ja = this;
    if (!p || !p.vysledek || !p.bod) return { ok: false, duvod: 'Není co uložit.' };
    const brani = this.braniUlozeni(volby);
    if (brani) return { ok: false, duvod: brani };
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

  // ---------- neprime zamereni: bod, na kterem rover nema fix, se spocita z delek, ktere uzivatel zmeril pasmem od pomocnych bodu a zadal rucne
  // Pomocny bod musi byt primo zmereny s fixem. Vrchol trasy (jedina poloha) ani dalsi bod z delek jim byt nesmi.
  Jadro.prototype.jePomocny = function (id) { const b = this.bod(id), m = this.platne(id); return !!b && !!m && spolehlive(m) && !b.zTrasy; };
  // Body pouzitelne jako pomocne pro zamereni bodu 'krome' (nebo noveho bodu), naposledy zmerene napred.
  Jadro.prototype.pomocneBody = function (krome) {
    const ja = this;
    return this.body.filter(function (b) { return b.id !== krome && ja.jePomocny(b.id); })
      .sort(function (a, b) { return ja.platne(a.id).cas < ja.platne(b.id).cas ? 1 : -1; });
  };

  // Ktere ze dvou mist lezi na vybrane strane; -1 = vyber chybi nebo neurci prave jedno. Strana se vztahuje k dvojici bodu, pro kterou ji uzivatel vybral:
  // po pridani dalsi delky muze vypocet mista popisovat podle jine dvojice a slovo 'vlevo' by samo ukazalo na opacne misto.
  function naStrane(reseni, body, strana) {
    const najdi = function (id) { return body.find(function (b) { return b.id === id; }); }, a = strana ? najdi(strana.od) : null, b = strana ? najdi(strana.k) : null;
    if (!a || !b) return -1;
    const sedi = reseni.map(function (r) { return (delky.odPrimky(a, b, r) > 0) === (strana.kde === 'vlevo'); });
    return sedi[0] === sedi[1] ? -1 : sedi.indexOf(true);
  }

  // Spocita bod z delek. Nic neuklada, vola se pri kazde zmene zadani.
  // vstup: { zpusob: 'delky' | 'primka', radky: [{ bod: 'P4', pasmo: delka v metrech nebo null }], bod: ID znovu zamerovaneho bodu nebo null,
  //   obvod: obvod kmene v metrech nebo null (delky jsou zmerene ke kure), prevyseni: o kolik lezi bod vys nez prvni pomocny bod nebo null,
  //   sikme: true = delky jsou zmerene sikmo po svahu, kde: 'mezi' | 'za_druhym' | 'za_prvnim' (jen primka),
  //   strana: { kde: 'vlevo' | 'vpravo', od, k } nebo null; plati pri pohledu od pomocneho bodu 'od' k bodu 'k' }
  // Vrati { ok: false, duvod, neuplne }, nebo { ok, zakladna, stred, od, k, body, reseni, vybrane, vysledek, upozorneni }: body a reseni maji souradnice
  // x, y v rovine kolem stredu, vysledek je hotove mereni k ulozeni (null, dokud neni vybrana strana).
  Jadro.prototype.vypocetNeprimo = function (vstup) {
    const ja = this, primka = vstup.zpusob === 'primka', ne = function (duvod, neuplne) { return { ok: false, duvod: duvod, neuplne: !!neuplne }; };
    const zadane = (vstup.radky || []).slice(0, primka ? 2 : 4).filter(function (r) { return r.bod || r.pasmo !== null; });
    const radky = zadane.filter(function (r) { return r.bod && (primka || r.pasmo !== null); });
    const maPrev = vstup.prevyseni !== null && vstup.prevyseni !== undefined, upozorneni = [];
    for (let i = 0; i < radky.length; i++) {
      const r = radky[i];
      if (radky.findIndex(function (x) { return x.bod === r.bod; }) !== i) return ne(r.bod + ' je zadaný dvakrát.');
      if (r.bod === vstup.bod || !this.jePomocny(r.bod)) return ne(r.bod + ' nemůže být pomocný bod. Potřebuje vlastní měření s RTK fixem.');
      if (r.pasmo !== null && !vRozsahu(r.pasmo, delky.ROZSAH)) return ne('Délka od ' + r.bod + ' musí být 0,05 až 100 m. Zadává se v metrech.');
    }
    if (radky.length < 2) return ne(primka ? 'Vyber dva pomocné body, které určují přímku.' : 'Vyber aspoň dva pomocné body a zadej k nim délky.', true);
    if (primka && radky.every(function (r) { return r.pasmo === null; })) return ne('Zadej délku aspoň od jednoho z bodů.', true);
    if (maPrev && !vRozsahu(vstup.prevyseni, [-100, 100])) return ne('Převýšení musí být −100 až 100 m.');
    if (vstup.sikme && !maPrev) return ne('U délek po svahu zadej převýšení bodu proti ' + radky[0].bod + '.', true);
    if (vstup.obvod !== null && vstup.obvod !== undefined && !vRozsahu(vstup.obvod, [0.05, 15])) return ne('Obvod kmene musí být 5 až 1500 cm.');
    const polohy = radky.map(function (r) { return ja.polohaBodu(r.bod); }), jiny = polohy.find(function (p) { return p.ramec !== polohy[0].ramec; });
    if (jiny) return ne(polohy[0].id + ' a ' + jiny.id + ' jsou zaměřené s různými základnami, které nejsou navázané.');
    const stred = vypocty.teziste(polohy), xy = vypocty.rovina(polohy, stred), kmen = vstup.obvod ? delky.polomer(vstup.obvod) : 0, body = [];
    for (let i = 0; i < radky.length; i++) {
      let d = radky[i].pasmo;
      if (d !== null && vstup.sikme) d = delky.vodorovna(d, polohy[0].vyskaEl + vstup.prevyseni - polohy[i].vyskaEl);
      if (radky[i].pasmo !== null && d === null) return ne('Převýšení je větší než délka od ' + radky[i].bod + '.');
      body.push({ id: radky[i].bod, x: xy[i].x, y: xy[i].y, d: d === null ? null : d + kmen, presnost: polohy[i].presnostH });
    }
    const v = primka ? delky.naPrimce(body[0], body[1], vstup.kde || 'mezi') : delky.protnuti(body);
    if (!v.ok) return v;
    zadane.forEach(function (r) { if (radky.indexOf(r) < 0) upozorneni.push(r.bod ? 'K bodu ' + r.bod + ' chybí délka, nepočítá se.' : 'Délka bez pomocného bodu se nepočítá.'); });
    radky.forEach(function (r) { if (ja.kontrolaBodu(r.bod, 0).stav === 'nesedi') upozorneni.push('Kontrolní měření bodu ' + r.bod + ' nesedí, může ležet jinde.'); });
    const m0 = this.platne(radky[0].bod), zakladna = m0.zakladna;
    v.reseni.forEach(function (r) { Object.assign(r, vypocty.zRoviny(stred, r.x, r.y)); });
    const vybrane = v.reseni.length === 1 ? 0 : naStrane(v.reseni, body, vstup.strana);
    const ven = { ok: true, zakladna: zakladna, stred: stred, od: v.od, k: v.k, body: body, reseni: v.reseni, vybrane: vybrane < 0 ? null : vybrane, vysledek: null, upozorneni: upozorneni };
    if (vybrane < 0) return ven;
    // souradnice se ukladaji jako u kazdeho mereni: vuci zakladne, bez opravy z navazani
    const r = v.reseni[vybrane], o = this.ramec(zakladna), g = geo.posunGeo(r.sirka, r.delka, 0, -o.e, -o.n, 0), z = this.zakladna(zakladna);
    const el = maPrev ? m0.vyskaEl + vstup.prevyseni : null;
    ven.vysledek = { sirka: g.lat, delka: g.lon, vyskaEl: el, vyskaNm: el === null ? null : m0.vyskaNm + vstup.prevyseni, vyskaVytycky: 0, vzorku: 0, rozptylPoloha: null, rozptylVyska: null,
      odZakladny: z ? geo.vzdalenost(z, geo.geoNaEcef(g.lat, g.lon, el === null ? m0.vyskaEl : el)) : null,
      presnostH: r.presnost, presnostV: null, presnostHMax: null, presnostVMax: null, pdopMax: null, druzicMin: null, kvalita: 'neprimo', bezFixu: false,
      doba: 0, vyrazeno: 0, useku: null, rozdilUseku: null, rozdilUsekuV: null, usekyNesedi: false,
      neprimo: { zpusob: primka ? 'primka' : 'delky', kde: primka ? vstup.kde || 'mezi' : null,
        pomocne: radky.map(function (x, i) { return { bod: x.bod, mereni: ja.platne(x.bod).klic, pasmo: x.pasmo, zbytek: r.zbytky[i] }; }),
        obvod: vstup.obvod || null, sikme: !!vstup.sikme, prevyseni: maPrev ? vstup.prevyseni : null,
        strana: primka ? null : { kde: r.strana, od: v.od, k: v.k }, uhel: r.uhel, neshoda: r.neshoda, nesedi: r.nesedi } };
    return ven;
  };

  Jadro.prototype.muzeNeprimo = function () {
    if (this.prumer) return { ok: false, duvod: 'Měření už běží.' };
    if (this.stavZakladny === 'ceka') return { ok: false, duvod: 'Nejdřív rozhodni o základně.' };
    return { ok: true, duvod: '' };
  };
  // Pripravi bod z delek k ulozeni stejne, jako by dobehlo mereni: dal se uklada pres ulozBod nebo ulozZnovu.
  Jadro.prototype.pripravNeprimo = function (ted, vstup) {
    const mm = this.muzeNeprimo();
    if (!mm.ok) return mm;
    if (vstup.bod && !this.bod(vstup.bod)) return { ok: false, duvod: 'Bod neexistuje.' };
    const v = this.vypocetNeprimo(vstup);
    if (!v.ok) return v;
    if (!v.vysledek) return { ok: false, duvod: 'Vyber, na které straně bod leží.' };
    this.prumer = { start: ted, konec: ted, vzorky: [], zakladna: v.zakladna, vysledek: v.vysledek, chyba: '', bod: vstup.bod || null, ucel: 'bod', cil: null,
                    porovnani: vstup.bod ? this.porovnej(vstup.bod, v.vysledek, v.zakladna) : null, bezFixu: false, neprimo: true, kontrola: null,
                    vyrazeno: { fix: 0, presnost: 0, pdop: 0 } };
    return { ok: true, duvod: '' };
  };
  // Zadani, ze ktereho ulozene mereni vzniklo (pro upravu delek a prepocet), nebo null u primeho mereni.
  Jadro.prototype.vstupNeprimo = function (m) {
    const n = m && m.neprimo;
    return !n ? null : { zpusob: n.zpusob, kde: n.kde, bod: m.bod, radky: n.pomocne.map(function (p) { return { bod: p.bod, pasmo: p.pasmo }; }),
      obvod: n.obvod, prevyseni: n.prevyseni, sikme: n.sikme, strana: n.strana };
  };
  // Pomocny bod mohl byt mezitim znovu zameren. Vrati { zmena, posun: o kolik metru by se bod po prepoctu posunul (null, kdyz ho z nich uz
  // spocitat nejde nebo jsou zamerene s nenavazanou zakladnou) }.
  Jadro.prototype.prepocetNeprimo = function (m) {
    const ja = this, zmena = m.neprimo.pomocne.some(function (p) { const x = ja.platne(p.bod); return !x || x.klic !== p.mereni; });
    const v = this.vypocetNeprimo(this.vstupNeprimo(m)), o = this.opravene(m);
    // ze dvou mist plati to, ktere je bliz ulozene poloze
    return { zmena: zmena, posun: v.ok && this.ramec(v.zakladna).koren === o.ramec ? Math.min.apply(null, v.reseni.map(function (r) { return vypocty.mezi(o, { sirka: r.sirka, delka: r.delka, vyskaEl: null }).vodorovne; })) : null };
  };

  // Navrh navazani zakladny odId na zakladnu naId pres body zmerene s obema.
  Jadro.prototype.navrhNavazani = function (odId, naId) {
    const ja = this, body = [];
    this.body.forEach(function (b) {
      const mm = ja.mereniBodu(b.id);                    // nejnovejsi napred
      // mereni bez fixu, mereni s neshodou useku a bod z delek pasmem se k navazani zakladen nepouziva
      const a = mm.find(function (m) { return m.zakladna === odId && spolehlive(m); }), c = mm.find(function (m) { return m.zakladna === naId && spolehlive(m); });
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

  // ---------- kody (typy) bodu; patri k projektu a prenaseji se zalohou
  Jadro.prototype.kody = function () {
    if (!Array.isArray(this.meta.kody)) this.meta.kody = kody.vychozi();
    return this.meta.kody;
  };
  Jadro.prototype.kod = function (id) { return this.kody().find(function (k) { return k.id === id; }) || null; };
  // Kolikaty bod s timto kodem by byl dalsi (pro popisek "Strom 3").
  Jadro.prototype.poradiKodu = function (id) { return this.body.filter(function (b) { return b.kod === id; }).length + 1; };
  Jadro.prototype.navrhPopisku = function (id, hodnoty) { const k = this.kod(id); return k ? kody.popisek(k, this.poradiKodu(id), hodnoty) : ''; };
  Jadro.prototype.pouzitiKodu = function (id) {
    const f = function (x) { return x.kod === id; };
    return this.body.filter(f).length + this.utvary.filter(f).length + this.trasy.filter(f).length;
  };
  // Naposledy pouzite kody napred, pak ostatni.
  Jadro.prototype.kodyPodlePouziti = function () {
    const posl = this.meta.posledniKody || [], vse = this.kody();
    return posl.map(function (id) { return vse.find(function (k) { return k.id === id; }); }).filter(function (k) { return k; })
      .concat(vse.filter(function (k) { return posl.indexOf(k.id) < 0; }));
  };
  // Prida novy kod, nebo upravi existujici (podle id). Klice kodu a poli se pri uprave nemeni.
  Jadro.prototype.ulozKod = function (definice, id) {
    const stary = id ? this.kod(id) : null;
    if (id && !stary) return { ok: false, duvod: 'Kód neexistuje.' };
    const v = kody.ocisti(definice, stary);
    if (!v.ok) return v;
    const seznam = this.kody();
    if (stary) seznam[seznam.indexOf(stary)] = v.kod;
    else {
      v.kod.id = kody.volnyKlic(v.kod.id, seznam.map(function (k) { return k.id; }));
      seznam.push(v.kod);
    }
    this.uloz('meta', this.meta);
    return { ok: true, id: v.kod.id };
  };
  // Smazat jde jen nepouzity kod; pouzity se nejdriv prevede na jiny.
  Jadro.prototype.smazKod = function (id) {
    const k = this.kod(id), n = this.pouzitiKodu(id);
    if (!k) return { ok: false, duvod: 'Kód neexistuje.' };
    if (n) return { ok: false, duvod: 'Kód „' + k.nazev + '“ je použitý (' + n + '×). Nejdřív ho převeď na jiný.' };
    if (this.kody().length < 2) return { ok: false, duvod: 'Poslední kód smazat nejde.' };
    this.meta.kody = this.kody().filter(function (x) { return x.id !== id; });
    this.meta.posledniKody = (this.meta.posledniKody || []).filter(function (x) { return x !== id; });
    this.uloz('meta', this.meta);
    return { ok: true };
  };
  // Prevede vsechny body, utvary a trasy z jednoho kodu na druhy. Ulozene hodnoty poli zustavaji.
  Jadro.prototype.prevedKod = function (z, na) {
    const ja = this;
    if (!this.kod(z) || !this.kod(na) || z === na) return { ok: false, duvod: 'Vyber dva různé kódy.' };
    let n = 0;
    [['body', this.body], ['utvary', this.utvary], ['trasy', this.trasy]].forEach(function (s) {
      s[1].forEach(function (x) { if (x.kod === z) { x.kod = na; n++; ja.uloz(s[0], x); } });
    });
    return { ok: true, pocet: n };
  };
  // Prida kody nactene ze souboru; kod se stejnym id uz v projektu se preskoci. Vrati { pridano, preskoceno }.
  Jadro.prototype.pridejKody = function (seznam) {
    const ja = this;
    let pridano = 0, preskoceno = 0;
    seznam.forEach(function (k) { if (ja.kod(k.id)) preskoceno++; else { ja.kody().push(k); pridano++; } });
    if (pridano) this.uloz('meta', this.meta);
    return { pridano: pridano, preskoceno: preskoceno };
  };
  // Klice poli pouzite v projektu (z definic kodu i z ulozenych hodnot), pro sloupce exportu.
  Jadro.prototype.klicePoli = function () {
    const ven = [];
    const pridej = function (k) { if (ven.indexOf(k) < 0) ven.push(k); };
    this.kody().forEach(function (k) { if (k.pole.length) k.pole.forEach(function (f) { pridej(f.klic); }); });
    this.body.forEach(function (b) { Object.keys(b.hodnoty || {}).forEach(pridej); });
    return ven;
  };

  // ---------- vypocty mezi body
  // Poloha bodu v opravenych souradnicich (po navazani zakladen) + udaje o kvalite, nebo null.
  Jadro.prototype.polohaBodu = function (id) {
    const m = this.platne(id);
    if (!m) return null;
    const o = this.opravene(m);
    return { id: id, sirka: o.sirka, delka: o.delka, vyskaEl: o.vyskaEl, ramec: o.ramec, bezFixu: !!m.bezFixu, kvalita: m.kvalita || 'fix',
             presnostH: typeof m.presnostH === 'number' ? m.presnostH : null, presnostV: typeof m.presnostV === 'number' ? m.presnostV : null };
  };
  // Poloha spicky vytycky roveru prevedena do ramce, ve kterem jsou body aktualni zakladny po navazani. null bez cerstve polohy.
  Jadro.prototype.polohaRoveru = function (ted) {
    const g = this.gga;
    if (!g || !this.dataCerstva(ted) || g.lat === null || g.vyskaEl === null) return null;
    const z = this.meta.aktualniZakladna, r = z ? this.ramec(z) : { koren: null, e: 0, n: 0, u: 0 };
    const p = geo.posunGeo(g.lat, g.lon, 0, r.e, r.n, r.u), e = this.presnost(ted);
    return { id: 'rover', sirka: p.lat, delka: p.lon, vyskaEl: g.vyskaEl - (this.meta.vyskaVytycky || 0) + r.u, ramec: r.koren,
             bezFixu: g.kvalita !== KVALITA_FIX, kvalita: nazevKvality(g.kvalita), presnostH: e ? e.h : null, presnostV: e ? e.v : null };
  };
  // Vzdalenost, smer a prevyseni od a k b (polohy z polohaBodu / polohaRoveru) s odhadem presnosti a varovanimi.
  Jadro.prototype.vypocetMezi = function (a, b) {
    if (!a || !b) return null;
    const m = vypocty.mezi(a, b);
    m.od = a.id; m.k = b.id;
    m.presnost = a.presnostH !== null && b.presnostH !== null ? Math.hypot(a.presnostH, b.presnostH) : null;
    m.presnostVyska = a.presnostV !== null && b.presnostV !== null ? Math.hypot(a.presnostV, b.presnostV) : null;
    m.bezFixu = a.bezFixu || b.bezFixu;
    m.zMapy = !!(a.zMapy || b.zMapy);
    // body ze zakladen, ktere spolu nejsou navazane, mohou byt vuci sobe posunute az o metry
    m.nenavazano = a.ramec !== null && b.ramec !== null && a.ramec !== b.ramec;
    return m;
  };

  // ---------- mereni v mape: docasne, nic se neuklada
  // misto = { bod: 'P3' } (zamereny bod), nebo { sirka, delka, presnost } (misto oznacene v mape). Misto z mapy neni zamereny bod: nema ID ani vysku.
  Jadro.prototype.polohaMista = function (misto) {
    if (misto.bod) return this.polohaBodu(misto.bod);
    return { id: null, sirka: misto.sirka, delka: misto.delka, vyskaEl: null, ramec: null, bezFixu: false, kvalita: null,
             presnostH: misto.presnost, presnostV: null, zMapy: true };
  };
  // Vzdalenost po lomene care (typ 'vzdalenost'), nebo vymera a obvod (typ 'plocha') pres oznacena mista v danem poradi.
  // Vrati { bodu, zMapy (kolik je z mapy), dost, delka (u plochy obvod), useky: [{ delka, presnost }], vymera, krizi, presnost (delky, nebo vymery), chybaObvodu,
  //         bezFixu, nenavazano, posun (o kolik muzou byt zamerene body vedle proti mape), zakladna (ktere se to tyka), mezi (jen u dvou mist), ulozit }.
  Jadro.prototype.vypocetMapy = function (typ, mista) {
    const ja = this, p = mista.map(function (m) { return ja.polohaMista(m); }).filter(function (x) { return x; });
    const n = p.length, plocha = typ === 'plocha', uzavrena = plocha && n > 2, xy = vypocty.rovina(p), ramce = [];
    p.forEach(function (x) { if (x.ramec !== null && ramce.indexOf(x.ramec) < 0) ramce.push(x.ramec); });
    const v = { typ: typ, bodu: n, zMapy: p.filter(function (x) { return x.zMapy; }).length, dost: n >= (plocha ? 3 : 2), delka: 0, useky: [], vymera: null,
                krizi: uzavrena && vypocty.krizi(xy), presnost: null, chybaObvodu: null, bezFixu: p.some(function (x) { return x.bezFixu; }), nenavazano: ramce.length > 1,
                posun: 0, zakladna: null, mezi: null, ulozit: false };
    if (v.zMapy && v.zMapy < n) {
      // zamerene body sedi na mapu jen tak presne, jak je znama absolutni poloha jejich zakladny
      const volna = ramce.find(function (r) { const z = ja.zakladna(r); return !z || z.zpusob !== 'znamy_bod'; });
      if (volna) { v.posun = CHYBA_ZAKLADNY; v.zakladna = volna; }
    }
    // Zamereny bod bez odhadu presnosti: mezi samymi zamerenymi body odhad neni, vedle mista z mapy je jeho chyba zanedbatelna.
    const chyba = function (idx, vymera) {
      const q = idx.map(function (i) { return p[i]; });
      if (q.some(function (x) { return x.presnostH === null; }) && !q.some(function (x) { return x.zMapy; })) return null;
      const b = idx.map(function (i) { return xy[i]; }), h = q.map(function (x) { return x.presnostH || 0; }), zamerene = q.map(function (x) { return !x.zMapy; });
      return vymera ? vypocty.chybaVymery(b, h, zamerene, v.posun) : vypocty.chybaDelky(b, h, uzavrena, zamerene, v.posun);
    };
    const vse = p.map(function (x, i) { return i; }), useku = uzavrena ? n : Math.max(0, n - 1);
    for (let i = 0; i < useku; i++) {
      const k = (i + 1) % n, d = vypocty.mezi(p[i], p[k]).vodorovne;
      v.delka += d;
      v.useky.push({ delka: d, presnost: chyba([i, k], false) });
    }
    if (plocha && v.dost && !v.krizi) { v.vymera = vypocty.plocha(xy); v.presnost = chyba(vse, true); }
    if (v.dost) { if (plocha) v.chybaObvodu = chyba(vse, false); else v.presnost = chyba(vse, false); }
    if (!plocha && n === 2) v.mezi = this.vypocetMezi(p[0], p[1]);
    v.ulozit = v.dost && !v.zMapy;          // linie a plochy se skladaji jen ze zamerenych bodu
    return v;
  };

  // ---------- linie a plochy: utvar odkazuje na body, delky a vymera se pocitaji vzdy znovu z jejich platnych mereni
  // { id: 'L1' | 'A1', typ: 'linie' | 'plocha', nazev, kod, body: [ID bodu v poradi], uzavrena }
  Jadro.prototype.utvar = function (id) { return this.utvary.find(function (u) { return u.id === id; }) || null; };
  Jadro.prototype.zalozUtvar = function (typ, body, nazev, kod) {
    const ja = this;
    if (typ !== 'linie' && typ !== 'plocha') return { ok: false, duvod: 'Neznámý typ útvaru.' };
    body = (body || []).slice();
    if (!body.length) return { ok: false, duvod: 'Vyber aspoň jeden bod.' };
    if (!body.every(function (b) { return ja.bod(b); })) return { ok: false, duvod: 'Některý z bodů neexistuje.' };
    if (kod && !this.kod(kod)) return { ok: false, duvod: 'Kód neexistuje.' };
    const plocha = typ === 'plocha', cislo = plocha ? this.meta.dalsiPlocha : this.meta.dalsiLinie;
    const u = { id: (plocha ? 'A' : 'L') + cislo, typ: typ, nazev: (nazev || '').trim().slice(0, 60), kod: kod || null, body: body, uzavrena: plocha };
    if (plocha) this.meta.dalsiPlocha++; else this.meta.dalsiLinie++;
    this.utvary.push(u);
    this.uloz('utvary', u);
    this.uloz('meta', this.meta);
    return { ok: true, id: u.id };
  };
  // zmeny: { nazev, kod, body, uzavrena }
  Jadro.prototype.upravUtvar = function (id, zmeny) {
    const u = this.utvar(id), ja = this;
    if (!u) return { ok: false, duvod: 'Útvar neexistuje.' };
    if (zmeny.body !== undefined) {
      if (!Array.isArray(zmeny.body) || !zmeny.body.length || !zmeny.body.every(function (b) { return ja.bod(b); })) return { ok: false, duvod: 'Útvar musí mít aspoň jeden existující bod.' };
      u.body = zmeny.body.slice();
    }
    if (zmeny.kod !== undefined) { if (zmeny.kod && !this.kod(zmeny.kod)) return { ok: false, duvod: 'Kód neexistuje.' }; u.kod = zmeny.kod || null; }
    if (zmeny.nazev !== undefined) u.nazev = String(zmeny.nazev).trim().slice(0, 60);
    if (zmeny.uzavrena !== undefined) u.uzavrena = u.typ === 'plocha' ? true : !!zmeny.uzavrena;
    this.uloz('utvary', u);
    return { ok: true };
  };
  Jadro.prototype.pridejDoUtvaru = function (id, bodId) {
    const u = this.utvar(id);
    if (!u || !this.bod(bodId)) return { ok: false, duvod: 'Útvar nebo bod neexistuje.' };
    u.body.push(bodId);
    this.uloz('utvary', u);
    return { ok: true };
  };
  // Smaze utvar; body zustanou.
  Jadro.prototype.smazUtvar = function (id) {
    const u = this.utvar(id);
    if (!u) return;
    this.utvary = this.utvary.filter(function (x) { return x !== u; });
    this.uloz('utvary', u, true);
  };
  // Utvary daneho typu geometrie, do kterych jde pri mereni pokracovat (naposledy zalozene napred).
  Jadro.prototype.utvaryKodu = function (kodId) {
    return this.utvary.filter(function (u) { return u.kod === kodId; }).reverse();
  };
  // Delka, obvod a vymera. vymera je null u linie, pri mene nez 3 bodech a kdyz se strany krizi (platna = false).
  Jadro.prototype.vypocetUtvaru = function (id) {
    const u = this.utvar(id), ja = this;
    if (!u) return null;
    const p = u.body.map(function (b) { return ja.polohaBodu(b); }).filter(function (x) { return x; });
    const ramce = {}, d = vypocty.delka(p, u.uzavrena);
    let bezFixu = false, sp = 0, np = 0;
    p.forEach(function (x) { ramce[x.ramec] = true; bezFixu = bezFixu || x.bezFixu; if (x.presnostH !== null) { sp = Math.max(sp, x.presnostH); np++; } });
    const v = { id: u.id, typ: u.typ, bodu: p.length, delka: d.vodorovna, sikma: d.sikma, vymera: null, platna: true,
                nenavazano: Object.keys(ramce).length > 1, bezFixu: bezFixu, presnost: np === p.length && np ? sp : null };
    if (u.typ === 'plocha') {
      const xy = vypocty.rovina(p);
      if (p.length < 3) v.platna = false;
      else if (vypocty.krizi(xy)) v.platna = false;
      else v.vymera = vypocty.plocha(xy);
      v.krizi = p.length >= 3 && !v.platna;
    }
    return v;
  };

  // ---------- zaznam trasy: vrchol = jedna poloha z roveru bez prumerovani, po zadane vzdalenosti nebo dobe
  // trasa { id: 'T1', nazev, kod, zakladna, nastaveni, zacatek, konec, stav: 'bezi' | 'pauza' | 'hotovo', useky: [[vrchol]] }
  // vrchol { sirka, delka, vyskaEl, vyskaNm, cas, k (kvalita), h (odhad vodorovne presnosti nebo null) }
  Jadro.prototype.trasa = function (id) { return this.trasy.find(function (t) { return t.id === id; }) || null; };
  Jadro.prototype.nastaveniTrasy = function () { return Object.assign({}, NASTAVENI_TRASY, this.meta.trasa || {}); };
  Jadro.prototype.nastavTrasu = function (zmeny) {
    const n = this.nastaveniTrasy();
    if (zmeny.vzdalenost !== undefined) { if (zmeny.vzdalenost !== 0 && !vRozsahu(zmeny.vzdalenost, ROZSAHY_TRASY.vzdalenost)) return { ok: false, duvod: 'Vzdálenost vrcholů musí být 0,1 až 100 m.' }; n.vzdalenost = zmeny.vzdalenost; }
    if (zmeny.cas !== undefined) { if (zmeny.cas !== 0 && !vRozsahu(zmeny.cas, ROZSAHY_TRASY.cas)) return { ok: false, duvod: 'Doba mezi vrcholy musí být 1 až 60 s.' }; n.cas = zmeny.cas; }
    if (zmeny.hranH !== undefined) { if (!vRozsahu(zmeny.hranH, ROZSAHY_TRASY.hranH)) return { ok: false, duvod: 'Hranice přesnosti musí být 1 až 100 cm.' }; n.hranH = zmeny.hranH; }
    if (zmeny.jenFix !== undefined) n.jenFix = !!zmeny.jenFix;
    if (!n.vzdalenost && !n.cas) return { ok: false, duvod: 'Zapni ukládání vrcholu po vzdálenosti nebo po čase.' };
    this.meta.trasa = n;
    this.uloz('meta', this.meta);
    return { ok: true };
  };
  Jadro.prototype.muzeTrasu = function (ted) {
    if (this.zaznam) return { ok: false, duvod: 'Záznam už běží.' };
    if (this.prumer) return { ok: false, duvod: 'Nejdřív dokonči měření bodu.' };
    if (!this.dataCerstva(ted)) return { ok: false, duvod: 'Z roveru nepřicházejí data.' };
    if (this.stavZakladny === 'zadna') return { ok: false, duvod: 'Čekám na polohu základny.' };
    if (this.stavZakladny === 'ceka') return { ok: false, duvod: 'Nejdřív rozhodni o základně.' };
    return { ok: true, duvod: '' };
  };
  Jadro.prototype.zacniTrasu = function (ted, nazev, kod) {
    const mm = this.muzeTrasu(ted);
    if (!mm.ok) return mm;
    if (kod && !this.kod(kod)) return { ok: false, duvod: 'Kód neexistuje.' };
    const t = { id: 'T' + this.meta.dalsiTrasa, nazev: (nazev || '').trim().slice(0, 60), kod: kod || null, zakladna: this.meta.aktualniZakladna,
                nastaveni: this.nastaveniTrasy(), vyskaVytycky: this.meta.vyskaVytycky || 0, zacatek: new Date(ted).toISOString(), konec: null, stav: 'bezi', useky: [[]] };
    this.meta.dalsiTrasa++;
    this.trasy.push(t);
    this.zaznam = { trasa: t, pauza: false, duvod: '', prerus: false, zmena: false, ulozeno: ted, vyrazeno: 0 };
    this.uloz('trasy', t);
    this.uloz('meta', this.meta);
    return { ok: true, id: t.id };
  };
  // Zpracuje jednu polohu behem zaznamu.
  Jadro.prototype.vrchol = function (z, ted) {
    const zz = this.zaznam, t = zz.trasa, n = t.nastaveni;
    if (zz.pauza) return;
    const e = this.presnost(ted);
    const dobra = z.lat !== null && z.vyskaEl !== null && z.kvalita > 0 && (!n.jenFix || z.kvalita === KVALITA_FIX) && (!e || e.h <= n.hranH);
    if (!dobra) { zz.prerus = true; zz.vyrazeno++; return; }      // trasa se tu prerusi, cara pres misto bez fixu se nedomaluje
    let usek = t.useky[t.useky.length - 1];
    const v = { sirka: z.lat, delka: z.lon, vyskaEl: z.vyskaEl - t.vyskaVytycky, vyskaNm: z.vyskaNm - t.vyskaVytycky,
                cas: new Date(ted).toISOString(), k: nazevKvality(z.kvalita), h: e ? e.h : null };
    if (zz.prerus && usek.length) { usek = []; t.useky.push(usek); }
    zz.prerus = false;
    if (usek.length) {
      const posl = usek[usek.length - 1];
      const poVzdalenosti = n.vzdalenost > 0 && vypocty.mezi(posl, v).vodorovne >= n.vzdalenost;
      const poCase = n.cas > 0 && ted - Date.parse(posl.cas) >= n.cas * 1000;
      if (!poVzdalenosti && !poCase) return;
    }
    usek.push(v);
    zz.zmena = true;
  };
  Jadro.prototype.pozastavTrasu = function (ted, duvod) {
    const zz = this.zaznam;
    if (!zz || zz.pauza) return;
    zz.pauza = true; zz.duvod = duvod || ''; zz.trasa.stav = 'pauza';
    zz.zmena = false; zz.ulozeno = ted;
    this.uloz('trasy', zz.trasa);
  };
  // Pokracovat jde jen se zakladnou, se kterou trasa zacala; po pauze zacina novy usek.
  Jadro.prototype.pokracujTrasu = function (ted) {
    const zz = this.zaznam;
    if (!zz || !zz.pauza) return { ok: false, duvod: 'Záznam není pozastavený.' };
    if (this.stavZakladny !== 'ok') return { ok: false, duvod: 'Nejdřív rozhodni o základně.' };
    if (this.meta.aktualniZakladna !== zz.trasa.zakladna) return { ok: false, duvod: 'Základna je jiná než na začátku trasy. Trasu ukonči a začni novou.' };
    zz.pauza = false; zz.duvod = ''; zz.prerus = true; zz.trasa.stav = 'bezi';
    return { ok: true };
  };
  Jadro.prototype.ukonciTrasu = function (ted) {
    const zz = this.zaznam;
    if (!zz) return null;
    const t = zz.trasa;
    t.useky = t.useky.filter(function (u) { return u.length; });
    t.stav = 'hotovo'; t.konec = new Date(ted).toISOString();
    this.zaznam = null;
    this.uloz('trasy', t);
    return t;
  };
  Jadro.prototype.smazTrasu = function (id) {
    const t = this.trasa(id);
    if (!t || (this.zaznam && this.zaznam.trasa === t)) return;
    this.trasy = this.trasy.filter(function (x) { return x !== t; });
    this.uloz('trasy', t, true);
  };
  Jadro.prototype.prejmenujTrasu = function (id, nazev) {
    const t = this.trasa(id);
    if (!t) return;
    t.nazev = String(nazev || '').trim().slice(0, 60);
    this.uloz('trasy', t);
  };
  // Vrcholy trasy v opravenych souradnicich (po navazani zakladen), po usecich.
  Jadro.prototype.usekyTrasy = function (t) {
    const r = this.ramec(t.zakladna);
    return t.useky.map(function (u) {
      return u.map(function (v) {
        const g = geo.posunGeo(v.sirka, v.delka, 0, r.e, r.n, r.u);
        return { sirka: g.lat, delka: g.lon, vyskaEl: v.vyskaEl + r.u, vyskaNm: v.vyskaNm + r.u, cas: v.cas, k: v.k, h: v.h, ramec: r.koren };
      });
    });
  };
  // Delka (mezery mezi useky se nepocitaji), pocty, doba a nejhorsi odhad presnosti.
  Jadro.prototype.souhrnTrasy = function (id) {
    const t = this.trasa(id);
    if (!t) return null;
    let vod = 0, sik = 0, n = 0, nej = null, prvni = null, posl = null;
    t.useky.forEach(function (u) {
      const d = vypocty.delka(u, false);
      vod += d.vodorovna; sik += d.sikma; n += u.length;
      u.forEach(function (v) { if (v.h !== null && v.h !== undefined) nej = Math.max(nej === null ? 0 : nej, v.h); if (!prvni) prvni = v.cas; posl = v.cas; });
    });
    return { id: t.id, delka: vod, sikma: sik, vrcholu: n, useku: t.useky.filter(function (u) { return u.length; }).length,
             doba: prvni ? (Date.parse(posl) - Date.parse(prvni)) / 1000 : 0, nejhorsi: nej, stav: t.stav };
  };
  // Z vybranych vrcholu udela body P a kazdy usek spoji do linie. volby: { kazdy: n } = kazdy n-ty vrchol, nebo { uhel: stupne } = zlomove body.
  // Prvni a posledni vrchol useku se bere vzdy. Vrati { ok, bodu, linie: [ID] }.
  Jadro.prototype.trasaNaBody = function (id, volby, ted) {
    const t = this.trasa(id), ja = this;
    if (!t || t.stav !== 'hotovo') return { ok: false, duvod: 'Trasa neexistuje nebo ještě běží.' };
    if (!this.zakladna(t.zakladna)) return { ok: false, duvod: 'Základna trasy neexistuje.' };
    volby = volby || {};
    const kazdy = Math.max(1, Math.round(volby.kazdy || 1)), cas = new Date(ted).toISOString(), linie = [];
    let bodu = 0;
    const nazev = t.nazev || t.id;
    t.useky.forEach(function (u) {
      if (!u.length) return;
      let idx;
      if (volby.uhel) idx = vypocty.zlomy(vypocty.rovina(u), volby.uhel);
      else { idx = []; for (let i = 0; i < u.length; i += kazdy) idx.push(i); if (idx[idx.length - 1] !== u.length - 1) idx.push(u.length - 1); }
      const ids = idx.map(function (i) {
        const v = u[i], bod = { id: 'P' + ja.meta.dalsiBod, cislo: ja.meta.dalsiBod, popisek: nazev + ' ' + (bodu + 1), poznamka: 'Vrchol trasy ' + t.id, vytvoren: cas,
                                kod: t.kod || null, hodnoty: {}, zTrasy: t.id };
        const m = { id: bod.id + '_' + t.zakladna, bod: bod.id, zakladna: t.zakladna, cas: v.cas, platne: true, sirka: v.sirka, delka: v.delka,
                    vyskaEl: v.vyskaEl, vyskaNm: v.vyskaNm, vyskaVytycky: t.vyskaVytycky || 0, vzorku: 1, rozptylPoloha: 0, rozptylVyska: 0, odZakladny: null,
                    presnostH: v.h === undefined ? null : v.h, presnostV: null, presnostHMax: v.h === undefined ? null : v.h, presnostVMax: null,
                    pdopMax: null, druzicMin: null, kvalita: v.k || 'fix', bezFixu: (v.k || 'fix') !== 'fix', doba: 0, vyrazeno: 0 };
        m.klic = m.id + '@' + m.cas;
        ja.meta.dalsiBod++; bodu++;
        ja.body.push(bod); ja.mereni.push(m);
        ja.uloz('body', bod); ja.uloz('mereni', m);
        return bod.id;
      });
      if (ids.length > 1) { const z = ja.zalozUtvar('linie', ids, nazev, t.kod); if (z.ok) linie.push(z.id); }
    });
    this.uloz('meta', this.meta);
    return { ok: true, bodu: bodu, linie: linie };
  };

  // ---------- cile vytyceni: rucne zadane nebo importovane souradnice; nejsou to zamerene body
  // { id: 'C1', nazev, sirka, delka, vyska (elipsoidicka nebo null), poznamka, puvod: 'rucne' | 'csv', stav: 'zbyva' | 'vytyceno', bod: ID vytyceneho bodu }
  Jadro.prototype.cil = function (id) { return this.cile.find(function (c) { return c.id === id; }) || null; };
  Jadro.prototype.pridejCil = function (c, puvod) {
    const nazev = String((c && c.nazev) || '').trim().slice(0, 60);
    if (!nazev) return { ok: false, duvod: 'Cíl musí mít název.' };
    if (!vRozsahu(c.sirka, [-90, 90]) || !vRozsahu(c.delka, [-180, 180])) return { ok: false, duvod: 'Šířka a délka musí být ve stupních ETRS89.' };
    const vyska = c.vyska === null || c.vyska === undefined || c.vyska === '' ? null : c.vyska;
    if (vyska !== null && !vRozsahu(vyska, [-1000, 10000])) return { ok: false, duvod: 'Výška není platné číslo.' };
    const x = { id: 'C' + this.meta.dalsiCil, nazev: nazev, sirka: c.sirka, delka: c.delka, vyska: vyska, poznamka: String(c.poznamka || '').trim().slice(0, 200),
                puvod: puvod || 'rucne', stav: 'zbyva', bod: null };
    this.meta.dalsiCil++;
    this.cile.push(x);
    this.uloz('cile', x);
    this.uloz('meta', this.meta);
    return { ok: true, id: x.id };
  };
  Jadro.prototype.smazCil = function (id) {
    const c = this.cil(id);
    if (!c) return;
    this.cile = this.cile.filter(function (x) { return x !== c; });
    this.uloz('cile', c, true);
  };
  Jadro.prototype.nastaveniVytyceni = function () { return Object.assign({ tolerance: vytyceni.TOLERANCE }, this.meta.vytyceni || {}); };
  Jadro.prototype.nastavVytyceni = function (zmeny) {
    if (!vRozsahu(zmeny.tolerance, [0.005, 1])) return { ok: false, duvod: 'Tolerance musí být 0,5 až 100 cm.' };
    this.meta.vytyceni = { tolerance: zmeny.tolerance };
    this.uloz('meta', this.meta);
    return { ok: true };
  };
  // Souradnice cile navigace. odkaz: { typ: 'cil', id: 'C1' } | { typ: 'bod', id: 'P3' } | { typ: 'vrchol', trasa: 'T1', usek, index }.
  // Vrati { id, nazev, sirka, delka, vyskaEl (nebo null), ramec (zakladna, ke ktere se souradnice vztahuji, nebo null u zadanych cilu) }.
  Jadro.prototype.cilNavigace = function (odkaz) {
    if (!odkaz) return null;
    if (odkaz.typ === 'cil') {
      const c = this.cil(odkaz.id);
      return c ? { typ: 'cil', id: c.id, nazev: c.nazev, sirka: c.sirka, delka: c.delka, vyskaEl: c.vyska, ramec: null } : null;
    }
    if (odkaz.typ === 'bod') {
      const b = this.bod(odkaz.id), p = this.polohaBodu(odkaz.id);
      return b && p ? { typ: 'bod', id: b.id, nazev: b.popisek, sirka: p.sirka, delka: p.delka, vyskaEl: p.vyskaEl, ramec: p.ramec } : null;
    }
    if (odkaz.typ === 'vrchol') {
      const t = this.trasa(odkaz.trasa), u = t && this.usekyTrasy(t)[odkaz.usek], v = u && u[odkaz.index];
      return v ? { typ: 'vrchol', id: t.id + '/' + (odkaz.usek + 1) + '/' + (odkaz.index + 1), nazev: (t.nazev || t.id) + ', vrchol ' + (odkaz.index + 1),
                   sirka: v.sirka, delka: v.delka, vyskaEl: v.vyskaEl, ramec: v.ramec } : null;
    }
    return null;
  };
  // Stav navigace k cili: kolik zbyva, zda je rover v toleranci a co na to kvalita polohy. null bez cile.
  Jadro.prototype.navigace = function (odkaz, ted) {
    const c = this.cilNavigace(odkaz);
    if (!c) return null;
    const r = this.polohaRoveru(ted), tol = this.nastaveniVytyceni().tolerance;
    // cil zamereny s jinou zakladnou, ktera neni navazana na aktualni, muze lezet jinde az o metry
    const akt = this.meta.aktualniZakladna ? this.ramec(this.meta.aktualniZakladna).koren : null;
    const ven = { cil: c, tolerance: tol, nenavazano: c.ramec !== null && akt !== null && c.ramec !== akt, data: !!r };
    if (!r) return ven;
    const o = vytyceni.odchylka(r, c);
    ven.e = o.e; ven.n = o.n; ven.u = o.u; ven.vodorovne = o.vodorovne; ven.azimut = o.azimut;
    ven.fix = !r.bezFixu; ven.kvalita = r.kvalita; ven.presnost = r.presnostH;
    ven.rezim = vytyceni.rezim(o.vodorovne);
    ven.slabaPresnost = r.presnostH !== null && r.presnostH > tol;      // tolerance nejde spolehlive dosahnout
    ven.vToleranci = ven.fix && o.vodorovne <= tol;                     // bez fixu se dosazeni nepotvrzuje
    ven.pipani = vytyceni.pipani(o.vodorovne, tol);
    return ven;
  };
  // Odchylka zamereneho bodu od cile: o kolik lezi zamereny bod na vychod, sever a vys nez cil.
  Jadro.prototype.odchylkaOdCile = function (odkaz, vysledek, zakladnaId) {
    const c = this.cilNavigace(odkaz);
    if (!c) return null;
    const o = this.opravene(Object.assign({ zakladna: zakladnaId }, vysledek));
    const m = vypocty.mezi({ sirka: c.sirka, delka: c.delka, vyskaEl: c.vyskaEl === null ? o.vyskaEl : c.vyskaEl }, o);
    return { nazev: c.nazev, e: m.e, n: m.n, u: c.vyskaEl === null ? null : m.prevyseni, vodorovne: m.vodorovne };
  };
  // Cile serazene podle vzdalenosti od roveru (bez polohy roveru v poradi zalozeni).
  Jadro.prototype.cilePodleVzdalenosti = function (ted) {
    const r = this.polohaRoveru(ted);
    return this.cile.map(function (c) {
      return { cil: c, vzdalenost: r ? vytyceni.odchylka(r, { sirka: c.sirka, delka: c.delka, vyskaEl: c.vyska }).vodorovne : null };
    }).sort(function (a, b) { return a.vzdalenost === null ? 0 : a.vzdalenost - b.vzdalenost; });
  };
  // Bod se smi pouzit jako stanoviste zakladny jen s primym merenim s fixem, jehoz useky se shoduji.
  Jadro.prototype.muzeBytStanoviste = function (bodId) { const m = this.platne(bodId); return !!m && spolehlive(m); };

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

  const api = { Jadro: Jadro, NASTAVENI: NASTAVENI, ROZSAHY: ROZSAHY, NASTAVENI_TRASY: NASTAVENI_TRASY, ROZSAHY_TRASY: ROZSAHY_TRASY,
    PRAH_USEKU: PRAH_USEKU, PRAH_USEKU_V: PRAH_USEKU_V, NEJDELE: NEJDELE, KONTROLA_PO: KONTROLA_PO,
    STARI_ODHADU: STARI_ODHADU, STARI_ZAKLADNY: STARI_ZAKLADNY, minVzorku: minVzorku, nazevKvality: nazevKvality, presnostMista: presnostMista, desetin: desetin, zaokrouhli: zaokrouhli, CHYBA_SNIMKU: CHYBA_SNIMKU, DOBA_UCHOVANI: DOBA_UCHOVANI, PRAH_POSUN: PRAH_POSUN, PRAH_NESHODA: PRAH_NESHODA, PRAH_OVERENI: PRAH_OVERENI, PRAH_ZAKLADNA: PRAH_ZAKLADNA, DOBA_PRUMERU: DOBA_PRUMERU, MIN_VZORKU: MIN_VZORKU, STARI_DAT: STARI_DAT };
  root.RTK = root.RTK || {};
  root.RTK.jadro = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
