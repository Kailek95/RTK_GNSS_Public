// Pravidla upozorneni: z prubezneho stavu a casu urci, co ma telefon ohlasit vibraci a tonem.
// Nesaha na prohlizec (vibrace a zvuk dela obrazovka), cas dostava zvenku, testuje se v Node.
(function (root) {
  'use strict';
  const PRODLEVA_FIX = 2000;       // ms: fix chybi dele nez...
  const PRODLEVA_DATA = 3000;      // ms: z roveru nic dele nez...
  const STARI_KOREKCI = 5;         // s: stari korekci ve vete GGA nad...
  const OPAKOVANI = 15000;         // ms: dokud stav trva, nejvys jednou za...

  // vibrace = delky v ms (vibrace, pauza, vibrace...), tony = [kmitocet Hz, delka ms] za sebou
  const UDALOSTI = {
    ztrata_fixu:     { nazev: 'Ztráta fixu',                  vibrace: [400, 150, 400],        tony: [[660, 180], [440, 260]], trva: true },
    navrat_fixu:     { nazev: 'Návrat fixu',                  vibrace: [120],                  tony: [[520, 120], [880, 180]], trva: false },
    vypadek_korekci: { nazev: 'Výpadek korekcí',              vibrace: [120, 100, 120, 100, 120], tony: [[700, 110], [0, 80], [700, 110], [0, 80], [700, 110]], trva: true },
    vypadek_dat:     { nazev: 'Výpadek dat z roveru',         vibrace: [1000],                 tony: [[220, 700]], trva: true },
    odpojeni:        { nazev: 'Odpojení roveru',              vibrace: [1000],                 tony: [[220, 700]], trva: true },
    zakladna_ceka:   { nazev: 'Základna čeká na rozhodnutí',  vibrace: [120, 100, 120],        tony: [[600, 140], [0, 90], [600, 140]], trva: true }
  };

  function Hlidac() {
    this.bezFixuOd = null;      // od kdy chybi fix (po tom, co uz jednou byl)
    this.bylFix = false;
    this.bylyKorekce = false;
    this.aktivni = {};          // typ -> cas posledniho ohlaseni, dokud stav trva
    this.ztlumeno = {};         // typ -> true do zmeny stavu
    this.hlasenaZtrata = false;
  }

  // stav = { zdroj: bool (rover nebo simulace je zapojena), odpojeno: bool (spojeni spadlo samo), posledniData: cas posledni vety nebo 0,
  //          kvalita: cislo z GGA nebo null, stariKorekci: s nebo null, zakladnaCeka: bool,
  //          korekceChodi: bool (rover korekce ze zakladny prijima, i kdyz je modul treba nepouziva) }
  // Vrati seznam typu udalosti, ktere se maji prave ted ohlasit.
  Hlidac.prototype.vyhodnot = function (stav, ted) {
    const ja = this, trva = {}, ven = [];
    const data = stav.zdroj && stav.posledniData > 0 && ted - stav.posledniData <= PRODLEVA_DATA;
    if (stav.odpojeno) trva.odpojeni = true;
    else if (stav.zdroj && stav.posledniData > 0 && !data) trva.vypadek_dat = true;
    if (data) {
      const fix = stav.kvalita === 4;
      if (fix) {
        if (this.hlasenaZtrata) ven.push('navrat_fixu');
        this.bylFix = true; this.bezFixuOd = null; this.hlasenaZtrata = false;
      } else if (this.bylFix) {
        if (this.bezFixuOd === null) this.bezFixuOd = ted;
        if (ted - this.bezFixuOd > PRODLEVA_FIX) { trva.ztrata_fixu = true; this.hlasenaZtrata = true; }
      }
      const korekce = stav.stariKorekci !== null && stav.stariKorekci !== undefined;
      if (korekce && stav.stariKorekci <= STARI_KOREKCI) this.bylyKorekce = true;
      // Modul stari neuvadi i tehdy, kdyz korekce chodi, ale ma malo druzic; to neni vypadek korekci.
      if (this.bylyKorekce && (korekce ? stav.stariKorekci > STARI_KOREKCI : !stav.korekceChodi)) trva.vypadek_korekci = true;
    }
    if (!stav.zdroj && !stav.odpojeno) { this.bylFix = false; this.bezFixuOd = null; this.hlasenaZtrata = false; this.bylyKorekce = false; }
    if (stav.zakladnaCeka) trva.zakladna_ceka = true;

    Object.keys(UDALOSTI).forEach(function (typ) {
      if (!UDALOSTI[typ].trva) return;
      if (!trva[typ]) { delete ja.aktivni[typ]; delete ja.ztlumeno[typ]; return; }
      if (ja.ztlumeno[typ]) return;
      if (ja.aktivni[typ] === undefined || ted - ja.aktivni[typ] >= OPAKOVANI) { ja.aktivni[typ] = ted; ven.push(typ); }
    });
    return ven;
  };

  // Ztlumi vse, co prave trva, do zmeny stavu.
  Hlidac.prototype.ztlum = function () {
    const ja = this;
    Object.keys(this.aktivni).forEach(function (t) { ja.ztlumeno[t] = true; });
  };
  Hlidac.prototype.trva = function () { const ja = this; return Object.keys(this.aktivni).filter(function (t) { return !ja.ztlumeno[t]; }); };

  // Vychozi nastaveni zarizeni (neuklada se do projektu).
  function vychozi() {
    const u = {};
    Object.keys(UDALOSTI).forEach(function (t) { u[t] = true; });
    return { vibrace: true, zvuk: true, hlasitost: 0.6, obrazovka: true, udalosti: u, vytyceni: true };
  }
  function slouc(ulozene) {
    const v = vychozi(), s = ulozene && typeof ulozene === 'object' ? ulozene : {};
    ['vibrace', 'zvuk', 'obrazovka', 'vytyceni'].forEach(function (k) { if (typeof s[k] === 'boolean') v[k] = s[k]; });
    if (typeof s.hlasitost === 'number' && s.hlasitost >= 0 && s.hlasitost <= 1) v.hlasitost = s.hlasitost;
    Object.keys(v.udalosti).forEach(function (t) { if (s.udalosti && typeof s.udalosti[t] === 'boolean') v.udalosti[t] = s.udalosti[t]; });
    return v;
  }

  const api = { Hlidac: Hlidac, UDALOSTI: UDALOSTI, vychozi: vychozi, slouc: slouc,
    PRODLEVA_FIX: PRODLEVA_FIX, PRODLEVA_DATA: PRODLEVA_DATA, STARI_KOREKCI: STARI_KOREKCI, OPAKOVANI: OPAKOVANI };
  root.RTK = root.RTK || {};
  root.RTK.upozorneni = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
