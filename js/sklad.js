// Uloziste v telefonu (IndexedDB). Sklady: zakladny, body, mereni, fotky, utvary, trasy, cile, meta.
(function (root) {
  'use strict';
  const VERZE = 3, SKLADY = ['zakladny', 'body', 'mereni', 'fotky', 'utvary', 'trasy', 'cile'];

  // nazev = databaze jednoho projektu (viz projekty.js). Prvni projekt pouziva puvodni nazev 'rtk-body'.
  function Sklad(nazev) { this.db = null; this.nazev = nazev || 'rtk-body'; }

  function slib(pozadavek) {
    return new Promise(function (ok, chyba) {
      pozadavek.onsuccess = function () { ok(pozadavek.result); };
      pozadavek.onerror = function () { chyba(pozadavek.error); };
    });
  }

  Sklad.prototype.otevri = function () {
    const ja = this;
    return new Promise(function (ok, chyba) {
      if (typeof indexedDB === 'undefined') return chyba(new Error('Prohlížeč nemá IndexedDB.'));
      const r = indexedDB.open(ja.nazev, VERZE);
      r.onupgradeneeded = function (e) {
        const db = r.result, t = r.transaction;
        if (e.oldVersion < 1) {
          db.createObjectStore('zakladny', { keyPath: 'id' });
          db.createObjectStore('body', { keyPath: 'id' });
          db.createObjectStore('meta', { keyPath: 'klic' });
        }
        if (e.oldVersion < 2) {
          // mereni: klic uz neni ID (jeden bod muze mit s jednou zakladnou vic mereni v historii)
          let stara = [];
          const zaloz = function () {
            const s = db.createObjectStore('mereni', { keyPath: 'klic' });
            stara.forEach(function (m) { m.klic = m.klic || (m.id + '@' + m.cas); s.put(m); });
            db.createObjectStore('fotky', { keyPath: 'klic', autoIncrement: true }).createIndex('bod', 'bod');
          };
          if (db.objectStoreNames.contains('mereni')) {
            const g = t.objectStore('mereni').getAll();
            g.onsuccess = function () { stara = g.result; db.deleteObjectStore('mereni'); zaloz(); };
          } else zaloz();
        }
        if (e.oldVersion < 3) {
          // linie a plochy, zaznamy tras, cile vytyceni; starsi projekty je dostanou prazdne
          ['utvary', 'trasy', 'cile'].forEach(function (s) { db.createObjectStore(s, { keyPath: 'id' }); });
        }
      };
      r.onsuccess = function () { ja.db = r.result; ok(); };
      r.onerror = function () { chyba(r.error); };
    });
  };

  Sklad.prototype.vse = function (sklad) { return slib(this.db.transaction(sklad).objectStore(sklad).getAll()); };

  // Nacte cely stav pro Jadro.
  Sklad.prototype.nacti = async function () {
    const meta = (await this.vse('meta'))[0];
    const cislo = function (a, b) { return Number(a.id.slice(1)) - Number(b.id.slice(1)); };     // P2 pred P10
    return { zakladny: (await this.vse('zakladny')).sort(cislo), body: (await this.vse('body')).sort(cislo), mereni: await this.vse('mereni'),
             utvary: await this.vse('utvary'), trasy: (await this.vse('trasy')).sort(cislo), cile: (await this.vse('cile')).sort(cislo), meta: meta };
  };

  Sklad.prototype.uloz = function (sklad, objekt) {
    const t = this.db.transaction(sklad, 'readwrite');
    t.objectStore(sklad).put(objekt);
    return new Promise(function (ok, chyba) { t.oncomplete = function () { ok(); }; t.onerror = function () { chyba(t.error); }; });
  };

  Sklad.prototype.smaz = function (sklad, klic) {
    const t = this.db.transaction(sklad, 'readwrite');
    t.objectStore(sklad).delete(klic);
    return new Promise(function (ok, chyba) { t.oncomplete = function () { ok(); }; t.onerror = function () { chyba(t.error); }; });
  };

  // ---------- fotky: { klic, bod, cas, data (Blob JPEG) }
  Sklad.prototype.pridejFotku = function (bod, data, cas) {
    return slib(this.db.transaction('fotky', 'readwrite').objectStore('fotky').add({ bod: bod, cas: cas || new Date().toISOString(), data: data }));
  };
  Sklad.prototype.fotkyBodu = function (bod) { return slib(this.db.transaction('fotky').objectStore('fotky').index('bod').getAll(bod)); };
  Sklad.prototype.smazFotku = function (klic) { return slib(this.db.transaction('fotky', 'readwrite').objectStore('fotky').delete(klic)); };
  Sklad.prototype.pocetFotek = async function () {
    const ven = {};
    (await this.vse('fotky')).forEach(function (f) { ven[f.bod] = (ven[f.bod] || 0) + 1; });
    return ven;
  };

  Sklad.prototype.zavri = function () { if (this.db) { this.db.close(); this.db = null; } };

  Sklad.prototype.smazVse = function () {
    const t = this.db.transaction(SKLADY.concat('meta'), 'readwrite');
    SKLADY.concat('meta').forEach(function (s) { t.objectStore(s).clear(); });
    return new Promise(function (ok, chyba) { t.oncomplete = function () { ok(); }; t.onerror = function () { chyba(t.error); }; });
  };

  root.RTK = root.RTK || {};
  root.RTK.sklad = { Sklad: Sklad };
})(typeof self !== 'undefined' ? self : globalThis);
