// Seznam projektu. Kazdy projekt ma vlastni databazi (viz sklad.js), takze ma vlastni body, zakladny, fotky a cislovani.
// Seznam je v databazi 'rtk-projekty': sklad 'projekty' { id, cislo, nazev, db, zalozen } a 'stav' { aktualni, dalsi }.
(function (root) {
  'use strict';

  function slib(pozadavek) {
    return new Promise(function (ok, chyba) {
      pozadavek.onsuccess = function () { ok(pozadavek.result); };
      pozadavek.onerror = function () { chyba(pozadavek.error); };
    });
  }

  function Projekty() { this.db = null; this.seznam = []; this.stav = null; }

  Projekty.prototype.otevri = function () {
    const ja = this;
    return new Promise(function (ok, chyba) {
      if (typeof indexedDB === 'undefined') return chyba(new Error('Prohlížeč nemá IndexedDB.'));
      const r = indexedDB.open('rtk-projekty', 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore('projekty', { keyPath: 'id' });
        r.result.createObjectStore('stav', { keyPath: 'klic' });
      };
      r.onsuccess = function () { ja.db = r.result; ok(); };
      r.onerror = function () { chyba(r.error); };
    });
  };

  Projekty.prototype.uloz = function (sklad, objekt) {
    const t = this.db.transaction(sklad, 'readwrite');
    t.objectStore(sklad).put(objekt);
    return new Promise(function (ok, chyba) { t.oncomplete = function () { ok(); }; t.onerror = function () { chyba(t.error); }; });
  };

  // Nacte seznam. Pri prvnim spusteni zalozi projekt nad puvodni databazi 'rtk-body', aby se dosavadni data neztratila.
  Projekty.prototype.nacti = async function () {
    this.seznam = (await slib(this.db.transaction('projekty').objectStore('projekty').getAll())).sort(function (a, b) { return a.cislo - b.cislo; });
    this.stav = (await slib(this.db.transaction('stav').objectStore('stav').get('stav'))) || { klic: 'stav', aktualni: null, dalsi: 1 };
    if (!this.seznam.length) await this.zaloz('Měření 1', 'rtk-body');
    if (!this.projekt(this.stav.aktualni)) await this.nastavAktualni(this.seznam[0].id);
  };

  Projekty.prototype.projekt = function (id) { return this.seznam.find(function (p) { return p.id === id; }) || null; };
  Projekty.prototype.aktualni = function () { return this.projekt(this.stav.aktualni); };

  Projekty.prototype.zaloz = async function (nazev, db) {
    const c = this.stav.dalsi, p = { id: 'p' + c, cislo: c, nazev: (nazev || '').trim().slice(0, 60) || 'Měření ' + c, db: db || 'rtk-body-p' + c, zalozen: new Date().toISOString() };
    this.stav.dalsi = c + 1;
    await this.uloz('projekty', p);
    await this.uloz('stav', this.stav);
    this.seznam.push(p);
    return p;
  };

  Projekty.prototype.prejmenuj = async function (id, nazev) {
    const p = this.projekt(id);
    nazev = (nazev || '').trim().slice(0, 60);
    if (!p || !nazev) return false;
    p.nazev = nazev;
    await this.uloz('projekty', p);
    return true;
  };

  Projekty.prototype.nastavAktualni = async function (id) {
    this.stav.aktualni = id;
    await this.uloz('stav', this.stav);
  };

  // Smaze projekt i s jeho databazi. Databaze musi byt predem zavrena.
  Projekty.prototype.smaz = async function (id) {
    const p = this.projekt(id);
    if (!p) return;
    await new Promise(function (ok) {
      const r = indexedDB.deleteDatabase(p.db);
      r.onsuccess = r.onerror = r.onblocked = function () { ok(); };
    });
    const t = this.db.transaction('projekty', 'readwrite');
    t.objectStore('projekty').delete(id);
    await new Promise(function (ok, chyba) { t.oncomplete = function () { ok(); }; t.onerror = function () { chyba(t.error); }; });
    this.seznam = this.seznam.filter(function (x) { return x.id !== id; });
  };

  root.RTK = root.RTK || {};
  root.RTK.projekty = { Projekty: Projekty };
})(typeof self !== 'undefined' ? self : globalThis);
