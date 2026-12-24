// Obrazovka Mereni, zdroj polohy, vyzva k zakladne, zaznam bodu. Pravidla jsou v jadro.js.
// Ostatni obrazovky (ui-*.js) se pripojuji pres RTK.app.
(function () {
  'use strict';
  const R = window.RTK, $ = function (id) { return document.getElementById(id); };
  const radky = new R.nmea.Radky();
  let vet = 0, chybnych = 0, novyFotky = [], kodBodu = null, popisekRucne = false;
  const SVETOVE = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];

  const app = R.app = {
    jadro: null, sklad: null, zdroj: null, ukladaSe: true, pocetFotek: {}, poZmene: [], priOkne: {},
    priKresleni: [], posledniData: 0, odpojeno: false, posledniUtvar: {},
    poMereni: null,             // zavola se jednou po ulozeni (s ID bodu) nebo zahozeni mereni, ktere spustila jina obrazovka
    $: $,
    m: function (v, mist) { return v === null || v === undefined ? '–' : v.toFixed(mist === undefined ? 2 : mist).replace('.', ',') + ' m'; },
    cm: function (v) { return (v * 100).toFixed(1).replace('.', ',') + ' cm'; },
    cislo: function (v, mist) { return v === null || v === undefined ? '–' : v.toFixed(mist === undefined ? 1 : mist).replace('.', ','); },
    pocet: function (n, jeden, par, hodne) { return n + ' ' + (n === 1 ? jeden : n >= 2 && n <= 4 ? par : hodne); },
    trvani: function (ms) {
      const min = Math.round(ms / 60000), h = Math.round(min / 60);
      return min < 90 ? min + ' min' : h < 48 ? h + ' h' : app.pocet(Math.round(h / 24), 'den', 'dny', 'dní');
    },
    // O kolik se lisi useky mereni oddelene vypadkem fixu; jmenuje jen to, co je pres hranici.
    textUseku: function (h, v) {
      const casti = [];
      if (h > R.jadro.PRAH_USEKU) casti.push('o ' + app.cm(h) + ' do strany');
      if (v > R.jadro.PRAH_USEKU_V) casti.push('o ' + app.cm(v) + ' ve výšce');
      return casti.join(' a ');
    },
    // Prubeh mereni slovy; po uplynuti nastavene doby rekne, kolik poloh jeste chybi a jak dlouho se nejvys ceka.
    textPrubehu: function (ted) {
      const j = app.jadro, b = j.prubeh(ted), vyr = j.textVyrazeno();
      if (!b) return '';
      if (!j.prumer.bezFixu && b.prodlouzeno)
        return 'Ještě sbírám dobré polohy: ' + b.vzorku + ' / ' + b.cil + ', nejdéle ' + Math.floor(b.nejdele / 60) + ':' + String(b.nejdele % 60).padStart(2, '0') +
          '. Drž výtyčku svisle.' + (vyr ? ' Zatím ' + vyr + '.' : '');
      return (j.prumer.bezFixu ? 'Měřím bez fixu' : 'Měřím, drž výtyčku svisle') + '… zbývá ' + (b.ceka ? 'nejméně ' : '') + b.zbyva + ' s' + (vyr ? ' · ' + vyr : '');
    },
    // Naplni vyber: polozky = [[hodnota, text]], zachova vybranou hodnotu, pokud v seznamu zustala.
    volby: function (vyber, polozky, vybrana) {
      const stara = vybrana === undefined ? vyber.value : vybrana;
      vyber.textContent = '';
      polozky.forEach(function (x) { const o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; vyber.append(o); });
      if (polozky.some(function (x) { return String(x[0]) === String(stara); })) vyber.value = stara;
    },
    // Polozky vyberu bodu: "P3 · popisek", nejnovejsi napred.
    polozkyBodu: function () {
      const j = app.jadro;
      return j.body.filter(function (b) { return j.platne(b.id); }).reverse().map(function (b) { return [b.id, b.id + ' · ' + b.popisek]; });
    },
    stupne: function (v) { return v === null || v === undefined ? '–' : v.toFixed(8) + '°'; },
    cas: function (iso) { return new Date(iso).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); },
    smer: function (az) { return Math.round(az) + '° (' + SVETOVE[Math.round(az / 45) % 8] + ')'; },
    prvek: function (znacka, trida, text) { const e = document.createElement(znacka); if (trida) e.className = trida; if (text !== undefined) e.textContent = text; return e; },
    zmena: function () { app.poZmene.forEach(function (f) { f(); }); },
    cekej: function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); },
    // Posle radky zakladne pres rover, s odstupem mezi nimi.
    posli: async function (seznam) {
      if (!app.zdroj) throw new Error('Není připojený rover ani simulace.');
      for (let i = 0; i < seznam.length; i++) { await app.zdroj.posli(seznam[i]); await app.cekej(350); }
    },
    stahni: function (nazev, data, typ) {
      const a = document.createElement('a'), url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: typ }));
      a.href = url; a.download = nazev; document.body.append(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    },
    // Zmensi fotku na delsi stranu 1600 px a vrati JPEG. Kdyz to nejde, vrati puvodni soubor.
    zmensi: async function (soubor) {
      try {
        const bm = await createImageBitmap(soubor), k = Math.min(1, 1600 / Math.max(bm.width, bm.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        const b = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.8); });
        return b || soubor;
      } catch (e) { return soubor; }
    },
    // Vykresli nahledy fotek do prvku; naKlik(fotka) pri klepnuti.
    nahledy: function (kam, fotky, naKlik) {
      kam.querySelectorAll('img').forEach(function (i) { URL.revokeObjectURL(i.src); });
      kam.textContent = '';
      fotky.forEach(function (f, i) {
        const b = app.prvek('button'), img = document.createElement('img');
        b.type = 'button'; b.setAttribute('aria-label', 'Fotka ' + (i + 1));
        img.src = URL.createObjectURL(f.data); img.alt = '';
        b.append(img); b.addEventListener('click', function () { naKlik(f, i); });
        kam.append(b);
      });
    },
    ukazFotku: function (data, naSmazat) {
      const d = $('dlgFotka'), url = URL.createObjectURL(data);
      $('fotkaObr').src = url;
      $('fotkaSmazat').onclick = function () { d.close(); naSmazat(); };
      $('fotkaZavrit').onclick = function () { d.close(); };
      d.onclose = function () { URL.revokeObjectURL(url); };
      d.showModal();
    }
  };

  // ---------- prijem dat
  function naText(text) {
    const ted = Date.now();
    app.posledniData = ted;
    radky.pridej(text).forEach(function (r) {
      const z = R.nmea.cti(r);
      if (!z) return;
      if (z.typ === 'CHYBA') { chybnych++; return; }
      vet++;
      app.jadro.prijmi(z, ted);
    });
  }

  function nastavZdroj(novy, popis) {
    if (app.zdroj) app.zdroj.stop();
    app.zdroj = novy;
    app.posledniData = 0; app.odpojeno = false;
    if (app.poZdroji) app.poZdroji();
    $('zdrojStav').textContent = popis;
    $('zdrojStav').classList.toggle('zije', !!novy);
    $('odpojit').disabled = !novy;
  }

  function text(id, t) { if ($(id).textContent !== t) $(id).textContent = t; }   // jen pri zmene, at ctecka nemluvi porad

  // ---------- kresleni
  function kresliMereni(ted) {
    const j = app.jadro, g = j.gga, cerstva = j.dataCerstva(ted);
    let trida = 'fix-nic', t = 'Bez dat', popis = app.zdroj ? 'Z roveru nepřicházejí data.' : 'Připoj rover nebo spusť simulaci na kartě Více.';
    if (cerstva) {
      if (g.kvalita === 4) { trida = 'fix-ok'; t = 'RTK fix'; popis = 'Přesnost v centimetrech. Můžeš měřit.'; }
      else if (g.kvalita === 5) { trida = 'fix-float'; t = 'Float'; popis = 'Přesnost v decimetrech. Počkej na fix.'; }
      else if (g.kvalita === 0) { trida = 'fix-spatne'; t = 'Bez polohy'; popis = 'Rover nevidí dost družic. Zkus volnější místo, nebo zaměř bod pásmem.'; }
      else if (j.korekceChodi(ted)) { trida = 'fix-spatne'; t = 'Bez RTK'; popis = 'Korekce ze základny přicházejí, ale rover je zatím nepoužívá. Když to trvá, nejspíš vidí málo družic: zkus volnější místo, nebo zaměř bod pásmem.'; }
      else { trida = 'fix-spatne'; t = 'Bez korekcí'; popis = 'Rover nedostává korekce ze základny.'; }
    }
    $('fix').className = 'fix ' + trida;
    text('fixText', t); text('fixPopis', popis);
    $('hSirka').textContent = cerstva ? app.stupne(g.lat) : '–';
    $('hDelka').textContent = cerstva ? app.stupne(g.lon) : '–';
    $('hVyskaNm').textContent = cerstva ? app.m(g.vyskaNm) : '–';
    $('hVyskaEl').textContent = cerstva ? app.m(g.vyskaEl) : '–';
    $('hDruzice').textContent = cerstva && g.druzice !== null ? String(g.druzice) : '–';
    $('hStari').textContent = cerstva && g.stariKorekci !== null ? g.stariKorekci.toFixed(1).replace('.', ',') + ' s' : '–';

    // odhad presnosti z modulu: barva podle nastavenych hranic, stav je i ve slovech
    const e = j.presnost(ted), nast = j.nastaveni(), pr = $('presnostRadek');
    pr.hidden = !(cerstva && e);
    if (cerstva && e) {
      const k = Math.max(e.h / nast.hranH, e.v / nast.hranV);
      pr.className = 'presnost ' + (k <= 1 ? 'presnost-ok' : k <= 2 ? 'presnost-horsi' : 'presnost-spatna');
      text('presnostRadek', '± ' + app.cm(e.h) + ' vodorovně · ± ' + app.cm(e.v) + ' svisle' + (k <= 1 ? '' : k <= 2 ? ' · nad hranicí' : ' · výrazně nad hranicí'));
    }
    const s = j.druzice(ted), dr = $('druziceRadek');
    dr.hidden = !(cerstva && s);
    if (cerstva && s) text('druziceRadek', app.textDruzic(s) + ' ›');

    const z = j.aktualni();
    let zt, zp = '';
    $('zakladna').classList.toggle('ceka', j.stavZakladny === 'ceka');
    $('zakladnaTlacitko').hidden = j.stavZakladny !== 'ceka';
    if (j.stavZakladny === 'ceka') {
      zt = 'Základna čeká na tvé rozhodnutí';
      zp = j.navrh.typ === 'nova' ? 'Rover přijímá základnu na nové poloze.' : 'Rover přijímá známou základnu ' + j.navrh.id + '.';
    } else if (j.stavZakladny === 'ok') {
      const d = j.vzdalenostOdZakladny();
      zt = 'Základna ' + z.id;
      zp = (d !== null && cerstva ? app.m(d, 1) + ' od roveru · ' : '') + 'potvrzena ' + app.cas(z.potvrzena);
    } else {
      zt = z ? 'Základna ' + z.id + ': čekám na její polohu' : 'Základna: zatím žádná data';
      zp = z ? 'Poloha se ověří, jakmile rover přijme korekce.' : '';
    }
    text('zakladnaText', zt); text('zakladnaPopis', zp);

    const mm = j.muzeMerit(ted);
    $('zamerit').disabled = !mm.ok;
    text('zameritDuvod', mm.ok || j.prumer ? '' : mm.duvod);
    $('zameritBezFixu').hidden = !(mm.bezFixu && !j.prumer);
    const zz = j.zaznam;
    $('zaznamInfo').hidden = !zz;
    if (zz) text('zaznamInfo', 'Záznam trasy ' + zz.trasa.id + (zz.pauza ? ' je pozastavený.' : ' běží.'));
    text('vytyckaInfo', j.meta.vyskaVytycky ? 'Od výšek se odečítá výtyčka ' + app.m(j.meta.vyskaVytycky, 3) + '.' : '');
  }

  function kresliVyzvu() {
    const j = app.jadro, d = $('dlgZakladna'), n = j.navrh;
    if (j.stavZakladny !== 'ceka') { if (d.open) d.close(); return; }
    const g = R.geo.ecefNaGeo(n.x, n.y, n.z);
    let nadpis, t;
    if (n.typ === 'nova') {
      nadpis = n.odId ? 'Nová poloha základny' : 'První základna';
      t = n.overeno ? 'Základna vysílá polohu, kterou jsi jí poslal. Chceš ji založit jako ' + n.id + '?'
        : n.odId ? 'Rover přijímá základnu, jejíž poloha se liší od základny ' + n.odId + '. Chceš ji založit jako ' + n.id + '?'
        : 'Rover přijímá polohu základny. Chceš ji založit jako ' + n.id + '?';
    } else {
      nadpis = 'Známá základna ' + n.id;
      t = n.overeno ? 'Základna vysílá polohu, kterou jsi jí poslal. Stojí na značce základny ' + n.id + '. Chceš s ní pokračovat?'
        : 'Rover přijímá základnu na poloze, která odpovídá dříve uložené základně ' + n.id + '. Chceš s ní pokračovat?';
    }
    text('dlgZakladnaNadpis', nadpis); text('dlgZakladnaText', t);
    $('dlgSirka').textContent = app.stupne(g.lat);
    $('dlgDelka').textContent = app.stupne(g.lon);
    $('dlgVyska').textContent = app.m(g.h);
    $('dlgRozdil').textContent = n.rozdil === null ? '–' : app.m(n.rozdil) + ' od ' + n.odId;
    text('dlgPotvrdit', n.typ === 'nova' ? 'Založit základnu ' + n.id : 'Pokračovat se základnou ' + n.id);
    if (!d.open && !j.odlozeno && !document.querySelector('dialog[open]')) d.showModal();
  }

  function textPorovnani(p) {
    const po = p.porovnani;
    let t = 'Posun proti ' + po.vuci + ': ' + app.cm(po.vodorovne) + ' směrem ' + app.smer(po.azimut) + (po.dVyska === null ? '' : ', výška ' + (po.dVyska >= 0 ? '+' : '−') + app.cm(Math.abs(po.dVyska))) + '.';
    if (po.jinaZakladna && !po.navazano)
      t += ' Bod byl změřen s jinou základnou, která s tou dnešní není navázaná, takže posun odpovídá hlavně rozdílu jejich poloh. Ulož měření a základny pak navaž na kartě Základna.';
    else if (po.velky)
      t += ' Posun je přes 10 cm. ' + (p.vysledek.neprimo ? 'Zkontroluj délky i pomocné body. Když jsou v pořádku, byla nejspíš vedle původní poloha.'
        : app.jadro.platne(p.bod).neprimo ? 'Původní poloha je z délek pásmem. Pod stromem a u zdi může být nová poloha o decimetry vedle, i když rover hlásí fix. Než původní nahradíš, změř délky znovu.'
        : 'Když se bod nepohnul, může mít základna dnes jinou polohu než minule (pak vyjde stejný posun u všech bodů).');
    return t;
  }

  // Co znovuzamereni rika o spravnosti bodu: nezavisla kontrola je az mereni aspon hodinu od jineho.
  function textKontroly(p) {
    const k = p.kontrola, v = p.vysledek;
    if (v.bezFixu || v.usekyNesedi || v.neprimo) return '';
    if (k) return ' Kontrola po ' + app.trvani(k.odstup) + (k.sedi ? ' sedí, bod bude ověřený.'
      : ' nesedí, nejspíš byl jeden z fixů falešný. Ulož i tohle měření a za hodinu změř bod potřetí: platí poloha, která se zopakuje.');
    const puvodni = app.jadro.platne(p.bod);
    return !puvodni.neprimo && p.konec - Date.parse(puvodni.cas) < R.jadro.KONTROLA_PO ? ' Od minulého měření neuplynula hodina, jako kontrola se tohle nepočítá.' : '';
  }

  function kresliBod(ted) {
    const j = app.jadro, d = $('dlgBod'), p = j.prumer;
    if (!p || p.ucel !== 'bod') { if (d.open) d.close(); return; }
    if (!d.open) d.showModal();
    const podil = j.podilPrumeru(ted), znovu = !!p.bod, pasmem = p.vysledek ? p.vysledek.neprimo : null;       // pasmem = bod z delek, nic se nemeri
    $('prubeh').hidden = !!pasmem;
    $('prubehPruh').style.width = Math.round(podil * 100) + '%';
    $('prubeh').setAttribute('aria-valuenow', String(Math.round(podil * 100)));
    $('prubeh').classList.toggle('chybny', !!p.chyba);
    let t;
    if (p.chyba) t = p.chyba;
    else if (pasmem) {
      t = 'Poloha ' + app.popisNeprimo(pasmem) + '. Odhad chyby ± ' + app.cm(p.vysledek.presnostH) + (pasmem.neshoda !== null && !pasmem.nesedi ? ', délky se shodují do ' + app.cm(pasmem.neshoda) : '') + '.' +
        (p.vysledek.vyskaEl === null ? ' Bod bude bez výšky.' : '');
    } else if (p.vysledek) {
      const v = p.vysledek, vyr = j.textVyrazeno();
      t = 'Hotovo: ' + v.vzorku + (v.vzorku === 1 ? ' vzorek' : ' vzorků') + ', rozptyl polohy ' + app.cm(v.rozptylPoloha) + ', výšky ' + app.cm(v.rozptylVyska) + '.' +
        (v.presnostH !== null ? ' Odhad přesnosti ± ' + app.cm(v.presnostH) + ' vodorovně, ± ' + app.cm(v.presnostV) + ' svisle.' : ' Rover neposílá odhad přesnosti.') +
        (vyr ? ' Celkem ' + vyr + '.' : '') + (v.rozptylPoloha > 0.30 && !v.usekyNesedi ? ' Rozptyl je velký, výtyčka se asi hýbala.' : '');
    } else t = app.textPrubehu(ted);
    text('prubehText', t);
    const b = j.prubeh(ted), u = b ? b.useky : p.vysledek ? { h: p.vysledek.rozdilUseku, v: p.vysledek.rozdilUsekuV, nesedi: p.vysledek.usekyNesedi } : null;
    const nesedi = pasmem ? pasmem.nesedi : !!u && u.nesedi, potvrdit = nesedi && !!p.vysledek;
    $('bodDokoncit').hidden = !(b && b.lzeDokoncit);
    if (b) text('bodDokoncit', 'Dokončit teď (' + b.vzorku + ' poloh)');
    $('usekyVarovani').hidden = !nesedi;
    if (nesedi) text('usekyVarovani', pasmem ? 'Délky se rozcházejí o ' + app.cm(pasmem.neshoda) + '. V některé je nejspíš omyl a bod může ležet jinde. Lepší je délky přeměřit a opravit.'
      : 'Po výpadku fixu vyšla poloha jinak ' + app.textUseku(u.h, u.v) + '. Jeden z fixů je nejspíš falešný a výsledek může být o decimetry vedle. Lepší je měřit znovu.');
    $('presRozdilRadek').hidden = !potvrdit;
    if (potvrdit) text('presRozdilText', pasmem ? 'Uložit přesto. Bod zůstane označený.' : 'Uložit přesto. Uloží se průměr a bod zůstane označený.');
    $('bezFixuVarovani').hidden = !p.bezFixu;
    if (p.bezFixu) text('bezFixuVarovani', p.vysledek && !p.vysledek.bezFixu ? 'Během měření byl RTK fix, bod se uloží jako běžný.'
      : 'Měření bez RTK fixu' + (p.vysledek ? ' (' + app.kvalita(p.vysledek.kvalita) + ')' : '') + ': přesnost může být decimetry až metry. Bod bude označený.');
    $('odchylkaCile').hidden = !(p.cil && p.odchylka);
    if (p.cil && p.odchylka) {
      const o = p.odchylka, zn = function (x) { return (x >= 0 ? '+' : '−') + app.cm(Math.abs(x)); };
      text('odchylkaCile', 'Odchylka od cíle „' + o.nazev + '“: ' + app.cm(o.vodorovne) + ' (východ ' + zn(o.e) + ', sever ' + zn(o.n) + (o.u === null ? '' : ', výška ' + zn(o.u)) + ').');
    }
    $('bodPole').hidden = znovu;
    $('porovnani').hidden = !(znovu && p.porovnani);
    if (znovu && p.porovnani) {
      const kon = p.kontrola;
      text('porovnani', textPorovnani(p) + textKontroly(p));
      $('porovnani').classList.toggle('velky-posun', p.porovnani.velky || !p.porovnani.navazano || !!(kon && !kon.sedi));
      $('porovnani').classList.toggle('dobra-zprava', !!(kon && kon.sedi));
    }
    $('bodUlozit').disabled = !p.vysledek || (potvrdit && !$('presRozdil').checked);
    $('bodZnovu').hidden = !(p.chyba || nesedi || pasmem);
    text('bodZnovu', pasmem ? 'Upravit délky' : 'Měřit znovu');
    if (znovu) {
      const b = j.bod(p.bod), jina = p.porovnani && p.porovnani.jinaZakladna;
      text('dlgBodNadpis', 'Znovu: ' + p.bod + ' · ' + b.popisek);
      text('bodUlozit', jina ? 'Uložit měření ' + p.bod + '_' + p.zakladna : 'Nahradit polohu');
      text('bodZahodit', 'Ponechat původní');
    } else {
      text('dlgBodNadpis', 'Nový bod P' + j.meta.dalsiBod + '_' + p.zakladna);
      text('bodUlozit', 'Uložit bod'); text('bodZahodit', 'Zahodit');
    }
  }

  app.kresli = function () {
    if (!app.jadro) return;
    const ted = Date.now();
    app.jadro.tik(ted);
    kresliMereni(ted);
    kresliBod(ted);
    if (app.kresliZnamy) app.kresliZnamy(ted);
    kresliVyzvu();
    if (app.kresliOdeslani) app.kresliOdeslani();
    app.priKresleni.forEach(function (f) { f(ted); });
    $('prijem').textContent = 'Vět: ' + vet + ' · chybných součtů: ' + chybnych;
  };

  function kresliNovyFotky() {
    app.nahledy($('novyFotky'), novyFotky, function (f, i) {
      app.ukazFotku(f.data, function () { novyFotky.splice(i, 1); kresliNovyFotky(); });
    });
  }
  async function pridejNove(vstup) {
    for (const s of Array.from(vstup.files)) novyFotky.push({ data: await app.zmensi(s) });
    vstup.value = '';
    kresliNovyFotky();
  }

  app.ukazOkno = function (id) {
    document.querySelectorAll('.okno').forEach(function (o) { o.hidden = o.id !== id; });
    document.querySelectorAll('.lista button').forEach(function (x) {
      const ja = x.dataset.okno === id;
      x.classList.toggle('aktivni', ja);
      if (ja) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
    });
    if (app.priOkne[id]) app.priOkne[id]();
  };

  // ---------- kod bodu v dialogu noveho bodu
  function navrhniPopisek() {
    const j = app.jadro;
    if (!popisekRucne) $('popisek').value = j.navrhPopisku(kodBodu, app.ctiPole($('kodPole'), j.kod(kodBodu)));
  }
  function vyberKod(id, hodnoty) {
    const j = app.jadro, k = j.kod(id) || j.kody()[0], rada = $('kodRada'), rychle = j.kodyPodlePouziti().slice(0, 4);
    kodBodu = k.id;
    rada.textContent = '';
    rychle.forEach(function (x) {
      const b = app.prvek('button', 'kod-tl' + (x.id === k.id ? ' aktivni' : ''), x.nazev);
      b.type = 'button'; b.style.borderLeftColor = x.barva; b.setAttribute('aria-pressed', x.id === k.id ? 'true' : 'false');
      b.addEventListener('click', function () { vyberKod(x.id); });
      rada.append(b);
    });
    const vRade = rychle.some(function (x) { return x.id === k.id; });
    app.volby($('kodDalsi'), [['', vRade ? 'Další kódy…' : 'Vyber kód']].concat(j.kody().map(function (x) { return [x.id, x.nazev]; })), vRade ? '' : k.id);
    app.kresliPole($('kodPole'), k, hodnoty || {}, 'np');
    $('utvarVolba').hidden = k.geometrie === 'bod';
    if (k.geometrie !== 'bod') {
      const plocha = k.geometrie === 'plocha', pol = [['', 'Nepřipojovat'], ['novy', plocha ? 'Nová plocha A' + j.meta.dalsiPlocha : 'Nová linie L' + j.meta.dalsiLinie]];
      j.utvaryKodu(k.id).forEach(function (u) { pol.push([u.id, 'Pokračovat v ' + u.id + (u.nazev ? ' · ' + u.nazev : '') + ' (bodů ' + u.body.length + ')']); });
      const posl = app.posledniUtvar[k.id];
      app.volby($('utvarKam'), pol, posl && j.utvar(posl) ? posl : 'novy');
    }
    navrhniPopisek();
  }

  function cistyFormular() {
    $('popisek').value = ''; $('poznamka').value = '';
    popisekRucne = false;
    novyFotky = []; kresliNovyFotky();
  }
  function bezHlasek() { $('bodChyba').textContent = ''; $('ulozeno').textContent = ''; $('presRozdil').checked = false; }

  // Spusti mereni noveho bodu. volby: { bezFixu, cil } (viz jadro), popisek = predvyplneny popisek (pomocny bod).
  app.zacniNovy = function (volby) {
    const j = app.jadro;
    if (!j.zacniPrumer(Date.now(), volby)) return false;
    cistyFormular(); bezHlasek();
    if (volby && (volby.cil || volby.popisek)) {
      // vytyceny nebo pomocny bod: kod bodoveho typu, k linii se sam nepripojuje, popisek podle cile
      const c = volby.cil ? j.cilNavigace(volby.cil) : { nazev: volby.popisek }, bodovy = j.kody().find(function (k) { return k.geometrie === 'bod'; });
      vyberKod(bodovy ? bodovy.id : undefined);
      if (!$('utvarVolba').hidden) $('utvarKam').value = '';
      if (c) { $('popisek').value = c.nazev; popisekRucne = true; }
    } else vyberKod((j.meta.posledniKody || [])[0]);
    app.ukazOkno('oknoMereni');
    app.kresli();
    $('popisek').focus();
    return true;
  };

  app.spustSim = function (scenar) {
    if (app.odemkniZvuk) app.odemkniZvuk();
    const z = new R.sim.ZdrojSim(scenar);
    nastavZdroj(z, 'Simulace');
    z.start(naText);
  };

  // Otevre ulozeni bodu spocitaneho z delek pasmem (vstup viz jadro.vypocetNeprimo). dal = uzivatel se jen vratil upravit delky, formular zustane.
  app.zacniNeprimo = function (vstup, dal) {
    const j = app.jadro, v = j.pripravNeprimo(Date.now(), vstup);
    if (!v.ok) return v;
    bezHlasek();
    if (!dal) {
      const strom = vstup.obvod ? j.kody().find(function (k) { return k.pole.some(function (f) { return f.klic === 'obvod_kmene_cm'; }); }) : null;
      cistyFormular();
      vyberKod(strom ? strom.id : (j.meta.posledniKody || [])[0], strom ? { obvod_kmene_cm: Math.round(vstup.obvod * 1000) / 10 } : {});
    }
    app.ukazOkno('oknoMereni');
    app.kresli();
    return v;
  };
  function poMereni(id) { const f = app.poMereni; app.poMereni = null; if (f) f(id); }

  // Spusti znovuzamereni bodu (vola detail bodu).
  app.zamerZnovu = function (bodId) {
    if (!app.jadro.zacniPrumer(Date.now(), { bod: bodId })) return false;
    bezHlasek();
    app.ukazOkno('oknoMereni');
    app.kresli();
    return true;
  };

  function zapoj() {
    const j = app.jadro;
    document.querySelectorAll('.lista button').forEach(function (b) { b.addEventListener('click', function () { app.ukazOkno(b.dataset.okno); }); });
    Object.keys(R.sim.SCENARE).forEach(function (k) { const o = app.prvek('option', '', R.sim.SCENARE[k]); o.value = k; $('scenar').append(o); });

    $('simStart').addEventListener('click', function () { app.spustSim($('scenar').value); });
    $('blePripojit').addEventListener('click', async function () {
      if (app.odemkniZvuk) app.odemkniZvuk();
      if (!R.ble.ZdrojBle.podporovano()) { $('bleInfo').textContent = 'Tento prohlížeč neumí Web Bluetooth. Použij Chrome nebo Edge.'; return; }
      const z = new R.ble.ZdrojBle();
      $('bleInfo').textContent = 'Připojuji…';
      try {
        await z.start(naText, function () { if (app.zdroj === z) { nastavZdroj(null, 'Odpojeno'); app.odpojeno = true; $('bleInfo').textContent = 'Rover se odpojil.'; } });
        nastavZdroj(z, 'Rover');
        $('bleInfo').textContent = 'Rover je připojený.';
      } catch (e) { $('bleInfo').textContent = 'Nepodařilo se připojit: ' + e.message; }
    });
    $('odpojit').addEventListener('click', function () { nastavZdroj(null, 'Nepřipojeno'); });

    $('zamerit').addEventListener('click', function () { app.zacniNovy(); });
    // mereni bez fixu: jen se zapnutym nastavenim a po potvrzeni u kazdeho mereni zvlast
    $('zameritBezFixu').addEventListener('click', function () {
      const g = j.gga;
      $('bfText').textContent = 'Rover teď nemá RTK fix (stav: ' + app.kvalita(R.jadro.nazevKvality(g ? g.kvalita : 0)) + '). Poloha může být vedle o decimetry až metry.';
      $('dlgBezFixu').showModal();
    });
    $('bfZrusit').addEventListener('click', function () { $('dlgBezFixu').close(); });
    $('bfPresto').addEventListener('click', function () {
      $('dlgBezFixu').close();
      if (!app.zacniNovy({ bezFixu: true })) $('zameritDuvod').textContent = j.muzeMerit(Date.now()).duvod;
    });
    $('kodDalsi').addEventListener('change', function () { if (this.value) vyberKod(this.value); });
    $('kodPole').addEventListener('input', navrhniPopisek);
    $('kodPole').addEventListener('change', navrhniPopisek);
    $('popisek').addEventListener('input', function () { popisekRucne = this.value.trim() !== ''; });
    $('novyFoto').addEventListener('change', function () { pridejNove(this); });
    $('novyGalerie').addEventListener('change', function () { pridejNove(this); });
    $('bodForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const p = j.prumer;
      let novy = null;
      if (p && p.bod) {
        const v = j.ulozZnovu(Date.now(), { presRozdil: $('presRozdil').checked });
        if (!v.ok) { $('bodChyba').textContent = v.duvod; return; }
        $('ulozeno').textContent = 'Uloženo: ' + v.id + (p.kontrola && p.kontrola.sedi ? ' · ověřeno' : '');
      } else {
        const popis = $('popisek').value, cil = p && p.cil;
        const v = j.ulozBod(popis, $('poznamka').value, Date.now(), { kod: kodBodu, hodnoty: app.ctiPole($('kodPole'), j.kod(kodBodu)),
          utvar: $('utvarVolba').hidden ? null : $('utvarKam').value || null, presRozdil: $('presRozdil').checked });
        if (!v.ok) { $('bodChyba').textContent = v.duvod; return; }
        const bod = novy = v.bod;
        if (v.utvar) app.posledniUtvar[kodBodu] = v.utvar;
        if (app.ukladaSe) for (const f of novyFotky) await app.sklad.pridejFotku(bod, f.data);
        if (novyFotky.length) app.pocetFotek[bod] = novyFotky.length;
        novyFotky = [];
        $('ulozeno').textContent = 'Uloženo: ' + v.id + ' · ' + popis.trim() + (v.utvar ? ' · připojeno k ' + v.utvar : '') + (cil ? ' · vytyčený cíl' : '');
      }
      if (p && p.neprimo) app.poUlozeniPasmem();
      app.zmena(); app.kresli();
      if (p && p.neprimo) $('ulozeno').scrollIntoView({ block: 'nearest' });      // bez fixu je karta Mereni plna hlasek a potvrzeni by zustalo pod okrajem
      poMereni(novy);
    });
    const zahod = function () { j.zahodPrumer(); app.kresli(); poMereni(null); };
    $('bodZahodit').addEventListener('click', zahod);
    $('bodZnovu').addEventListener('click', function () {      // kdyz zrovna chybi fix, okno zustane i s vyplnenym popiskem
      if (j.prumer && j.prumer.neprimo) { j.zahodPrumer(); app.kresli(); app.upravDelky(); return; }
      const v = j.opakujPrumer(Date.now());
      $('bodChyba').textContent = v.ok ? '' : v.duvod;
      if (v.ok) $('presRozdil').checked = false;
      app.kresli();
    });
    $('bodDokoncit').addEventListener('click', function () { j.dokonciPrumer(Date.now()); app.kresli(); });
    $('presRozdil').addEventListener('change', app.kresli);
    $('dlgBod').addEventListener('cancel', function (e) { e.preventDefault(); zahod(); });

    $('zakladnaTlacitko').addEventListener('click', function () { j.odlozeno = false; app.kresli(); });
    $('dlgPotvrdit').addEventListener('click', function () { j.potvrdZakladnu(Date.now()); app.zmena(); app.kresli(); });
    $('dlgOdlozit').addEventListener('click', function () { j.odlozZakladnu(); $('dlgZakladna').close(); app.kresli(); });
    $('dlgZakladna').addEventListener('cancel', function () { j.odlozZakladnu(); });   // klavesa Esc = "Teď ne"

    $('vytycka').value = j.meta.vyskaVytycky || 0;
    $('vytyckaUlozit').addEventListener('click', function () {
      const v = Number($('vytycka').value);
      if (isFinite(v) && v >= 0 && v <= 10) j.nastavVytycku(v); else $('vytycka').value = j.meta.vyskaVytycky || 0;
      app.kresli();
    });

    $('smazat').addEventListener('click', function () {
      if (window.confirm('Opravdu smazat projekt „' + app.projekt.nazev + '“ se všemi body, fotkami a základnami bez exportu? Nejde to vrátit.')) app.smazProjekt();
    });
  }

  // Smaze otevreny projekt i s daty a otevre jiny; kdyz zadny nezbyl, zalozi prazdny.
  app.smazProjekt = async function () {
    if (app.ukladaSe) {
      app.sklad.zavri();
      await app.projekty.smaz(app.projekt.id);
      app.zapomenPasmo();
      if (!app.projekty.seznam.length) await app.projekty.zaloz('');
      await app.projekty.nastavAktualni(app.projekty.seznam[0].id);
    }
    location.reload();
  };

  app.start = async function () {
    let stav = {}, trvale = null;
    app.projekty = new R.projekty.Projekty();
    try {
      await app.projekty.otevri(); await app.projekty.nacti();
      app.projekt = app.projekty.aktualni();
      app.sklad = new R.sklad.Sklad(app.projekt.db);
      await app.sklad.otevri(); stav = await app.sklad.nacti(); app.pocetFotek = await app.sklad.pocetFotek();
    } catch (e) { app.ukladaSe = false; app.projekt = app.projekt || { id: '', nazev: 'bez úložiště', db: '' }; }
    $('projektNazev').textContent = app.projekt.nazev;
    document.title = 'Zaměřeno – ' + app.projekt.nazev;
    try { if (navigator.storage && navigator.storage.persist) trvale = await navigator.storage.persist(); } catch (e) { /* neni k dispozici */ }
    app.jadro = new R.jadro.Jadro(stav, function (kam, co, smazat) {
      if (!app.ukladaSe) return;
      (smazat ? app.sklad.smaz(kam, co.id) : app.sklad.uloz(kam, co)).catch(function () { app.ukladaSe = false; });
    });
    app.jadro.pocetFotek = app.pocetFotek;
    app.trvale = trvale;
    zapoj();
    (app.zapojeni || []).forEach(function (f) { f(); });
    app.poZmene.push(function () {
      app.jadro.pocetFotek = app.pocetFotek;
      $('skladInfo').textContent = (app.ukladaSe ? '' : 'POZOR: úložiště není dostupné, data po zavření zmizí. ') +
        'Projekt „' + app.projekt.nazev + '“: bodů ' + app.jadro.body.length + ', základen ' + app.jadro.zakladny.length + '. ' +
        (trvale === true ? 'Úložiště je trvalé.' : 'Prohlížeč může data při nedostatku místa smazat, po měření udělej export.');
    });
    app.zmena();
    const sim = new URLSearchParams(location.search).get('sim');
    if (sim) app.spustSim(sim);
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('sw.js').catch(function () {});
    setInterval(app.kresli, 200);
    app.kresli();
  };
})();
