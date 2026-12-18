#pragma once
// Souhrn druzic z vet NMEA GSA a GSV (spolecne pro rover i testy na PC).
// Vety GSA a GSV se do telefonu neposilaji; rover z nich sklada dve kratke vlastni vety:
//   PSATS,<pdop>,<hdop>,<vdop>,<gpsU>,<gpsV>,<gloU>,<gloV>,<galU>,<galV>,<bdsU>,<bdsV>,<qzsU>,<qzsV>
//   PSKY,<n>,<i>{,<S>,<prn>,<el>,<az>,<snr>,<u>} az 6x
// U = pocet druzic pouzitych v reseni, V = pocet viditelnych, S = pismeno systemu (G R E C J).
// Funkce vraceji telo vety bez '$' a bez '*CS'; soucet a konec radku doplni volajici.
// Zadny pristup k hardwaru, zadna dynamicka pamet.
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

#define SAT_MAX 72          // velikost tabulky druzic
#define SAT_TTL 3           // po tolika volanich satTick() bez nove zpravy udaj zastara
#define SAT_PER_SKY 6       // nejvyse tolik druzic v jedne vete PSKY
#define SAT_FIELDS 24       // nejvyse tolik poli ve vete GSA nebo GSV
#define SAT_BODY 128        // doporucena velikost bufferu pro telo vety PSATS a PSKY

struct SatRec {
  uint8_t sys;              // 0 = volny radek, 1 GPS, 2 GLONASS, 3 Galileo, 4 BeiDou, 5 QZSS
  uint8_t seenAge;          // pocet satTick() od posledni vety GSV s touto druzici
  uint8_t usedAge;          // pocet satTick() od posledni vety GSA s touto druzici
  int8_t el;                // vyska ve stupnich, -1 = neznama
  int8_t snr;               // nejvyssi odstup signalu v teto sekunde, -1 = zadny
  int8_t snrPrev;           // totez za predchozi sekundu
  int16_t az;               // azimut ve stupnich, -1 = neznamy
  uint16_t prn;             // cislo druzice tak, jak je ve vete GSV
};

static SatRec satTab[SAT_MAX];
static int16_t satDop[3] = {-1, -1, -1};   // PDOP, HDOP, VDOP v setinach, -1 = neznamy
static uint8_t satDopAge = SAT_TTL;

// Vsechno zapomene (pouzivaji testy).
static inline void satReset() {
  memset(satTab, 0, sizeof(satTab));
  satDop[0] = satDop[1] = satDop[2] = -1;
  satDopAge = SAT_TTL;
}

static inline int satHex(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}

// Cele cislo bez znamenka na zacatku pole. Prazdne nebo necislene pole = -1.
static inline int satInt(const char *p) {
  if (*p < '0' || *p > '9') return -1;
  int v = 0;
  for (int i = 0; i < 5 && *p >= '0' && *p <= '9'; i++, p++) v = v * 10 + (*p - '0');
  return v;
}

// DOP v setinach. Prazdne pole nebo hodnota 99 a vic (modul ji posila bez polohy) = -1.
static inline int satDopParse(const char *p) {
  int v = satInt(p);
  if (v < 0 || v >= 99) return -1;
  v *= 100;
  while (*p >= '0' && *p <= '9') p++;
  if (*p == '.') {
    p++;
    if (*p >= '0' && *p <= '9') { v += (*p - '0') * 10; p++; }
    if (*p >= '0' && *p <= '9') v += *p - '0';
  }
  return v;
}

// System podle dvou pismen za '$'. 0 = GN nebo neznamy.
static inline int satSysOfTalker(const char *t) {
  if (t[0] == 'G' && t[1] == 'P') return 1;
  if (t[0] == 'G' && t[1] == 'L') return 2;
  if (t[0] == 'G' && t[1] == 'A') return 3;
  if ((t[0] == 'G' && t[1] == 'B') || (t[0] == 'B' && t[1] == 'D')) return 4;
  if ((t[0] == 'G' && t[1] == 'Q') || (t[0] == 'Q' && t[1] == 'Z')) return 5;
  return 0;
}

// Najde radek druzice, pripadne zalozi novy. Pri plne tabulce vrati 0.
static inline SatRec *satFind(int sys, int prn) {
  SatRec *freeRec = 0;
  for (int i = 0; i < SAT_MAX; i++) {
    SatRec *r = &satTab[i];
    if (r->sys == sys && r->prn == prn) return r;
    if (!r->sys && !freeRec) freeRec = r;
  }
  if (!freeRec) return 0;
  freeRec->sys = (uint8_t)sys;
  freeRec->prn = (uint16_t)prn;
  freeRec->seenAge = freeRec->usedAge = SAT_TTL;
  freeRec->el = freeRec->snr = freeRec->snrPrev = -1;
  freeRec->az = -1;
  return freeRec;
}

// Vola se pro kazdou vetu NMEA (retezec od '$', konec radku nevadi).
// Vrati true, kdyz to byla veta GSA nebo GSV se spravnym kontrolnim souctem a zpracovala se.
static inline bool satFeed(const char *line) {
  if (line[0] != '$' || strlen(line) < 10) return false;
  bool gsa = !strncmp(line + 3, "GSA,", 4);
  bool gsv = !strncmp(line + 3, "GSV,", 4);
  if (!gsa && !gsv) return false;

  // kontrolni soucet: XOR znaku mezi '$' a '*'
  uint8_t cs = 0;
  const char *end = line + 1;
  while (*end && *end != '*') cs ^= (uint8_t)*end++;
  if (*end != '*') return false;
  int hi = satHex(end[1]);
  if (hi < 0) return false;
  int lo = satHex(end[2]);
  if (lo < 0 || ((hi << 4) | lo) != cs) return false;

  // zacatky poli; pole konci carkou nebo hvezdickou
  const char *f[SAT_FIELDS];
  int nf = 0;
  f[nf++] = line + 1;
  for (const char *q = line + 1; q < end; q++)
    if (*q == ',') {
      if (nf >= SAT_FIELDS) return false;
      f[nf++] = q + 1;
    }

  int sys = satSysOfTalker(line + 1);

  if (gsa) {
    // GxGSA,rezim,typ,12x PRN,PDOP,HDOP,VDOP[,systemId]
    if (nf < 18) return false;
    for (int i = 0; i < 3; i++) satDop[i] = (int16_t)satDopParse(f[15 + i]);
    satDopAge = 0;
    if (nf >= 19) {
      int id = satInt(f[18]);
      if (id >= 0) sys = (id >= 1 && id <= 5) ? id : 0;   // jine systemy se nepocitaji
    }
    if (!sys) return true;      // GNGSA bez systemId: system se neda urcit, staci DOP
    for (int i = 3; i < 15; i++) {
      int prn = satInt(f[i]);
      if (prn <= 0 || prn > 999) continue;
      SatRec *r = satFind(sys, prn);
      if (r) r->usedAge = 0;
    }
    return true;
  }

  // GxGSV,vet,index,viditelnych,{PRN,vyska,azimut,snr} az 4x[,signalId]
  if (!sys || nf < 4) return false;
  int rest = nf - 4;
  if (rest % 4 > 1) return false;                         // zbytek 1 = signalId na konci, jinak poskozena veta
  for (int i = 0; i < rest / 4; i++) {
    const char **q = f + 4 + 4 * i;
    int prn = satInt(q[0]);
    if (prn <= 0 || prn > 999) continue;
    SatRec *r = satFind(sys, prn);
    if (!r) continue;
    int el = satInt(q[1]), az = satInt(q[2]), snr = satInt(q[3]);
    if (el >= 0 && el <= 90) r->el = (int8_t)el;
    if (az >= 0 && az <= 360) r->az = (int16_t)(az % 360);
    if (snr > 99) snr = 99;
    if (snr > r->snr) r->snr = (int8_t)snr;               // vic pasem teze druzice: zustane nejsilnejsi
    r->seenAge = 0;
  }
  return true;
}

// Vola se jednou za sekundu. Druzice, o ktere SAT_TTL sekund neprisla zadna veta, vypadne.
static inline void satTick() {
  for (int i = 0; i < SAT_MAX; i++) {
    SatRec *r = &satTab[i];
    if (!r->sys) continue;
    if (r->seenAge < 255) r->seenAge++;
    if (r->usedAge < 255) r->usedAge++;
    r->snrPrev = r->snr;
    r->snr = -1;
    if (r->seenAge >= SAT_TTL && r->usedAge >= SAT_TTL) r->sys = 0;
  }
  if (satDopAge < 255) satDopAge++;
}

// Telo vety PSATS. Vraci delku textu.
static inline int satBuildStats(char *body, size_t n) {
  int u[6] = {0}, v[6] = {0};
  for (int i = 0; i < SAT_MAX; i++) {
    const SatRec *r = &satTab[i];
    if (!r->sys) continue;
    v[r->sys]++;
    if (r->usedAge < SAT_TTL) u[r->sys]++;
  }
  char d[3][12];
  for (int i = 0; i < 3; i++) {
    d[i][0] = 0;
    if (satDopAge < SAT_TTL && satDop[i] >= 0) {
      int t = (satDop[i] + 5) / 10;                       // setiny -> desetiny se zaokrouhlenim
      snprintf(d[i], sizeof(d[i]), "%d.%d", t / 10, t % 10);
    }
  }
  int len = snprintf(body, n, "PSATS,%s,%s,%s,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d", d[0], d[1], d[2],
                     u[1], v[1], u[2], v[2], u[3], v[3], u[4], v[4], u[5], v[5]);
  if (len >= (int)n) len = n ? (int)n - 1 : 0;
  return len;
}

// Pocet vet PSKY potrebnych pro vsechny druzice v tabulce (nejmene 1).
static inline int satSkyCount() {
  int c = 0;
  for (int i = 0; i < SAT_MAX; i++)
    if (satTab[i].sys) c++;
  return c ? (c + SAT_PER_SKY - 1) / SAT_PER_SKY : 1;
}

// Telo vety PSKY cislo index (1..total); total je hodnota ze satSkyCount() na zacatku davky.
// Druzice jdou podle systemu a cisla. Buffer ma mit aspon SAT_BODY znaku. Vraci delku textu.
static inline int satBuildSky(int index, int total, char *body, size_t n) {
  static const char letter[] = "?GRECJ";
  int len = snprintf(body, n, "PSKY,%d,%d", total, index);
  int from = (index - 1) * SAT_PER_SKY, k = 0;
  for (int sys = 1; sys <= 5 && k < from + SAT_PER_SKY; sys++) {
    int last = 0;
    while (k < from + SAT_PER_SKY) {
      const SatRec *best = 0;                             // dalsi druzice systemu podle cisla
      for (int i = 0; i < SAT_MAX; i++) {
        const SatRec *r = &satTab[i];
        if (r->sys == sys && r->prn > last && (!best || r->prn < best->prn)) best = r;
      }
      if (!best) break;
      last = best->prn;
      if (k++ < from) continue;
      char el[8] = "", az[8] = "", snr[8] = "";
      int s = best->snr > best->snrPrev ? best->snr : best->snrPrev;
      if (best->el >= 0) snprintf(el, sizeof(el), "%d", best->el);
      if (best->az >= 0) snprintf(az, sizeof(az), "%d", best->az);
      if (s >= 0) snprintf(snr, sizeof(snr), "%d", s);
      if (len < (int)n)
        len += snprintf(body + len, n - len, ",%c,%u,%s,%s,%s,%d", letter[sys], (unsigned)best->prn, el, az, snr,
                        best->usedAge < SAT_TTL ? 1 : 0);
    }
  }
  if (len >= (int)n) len = n ? (int)n - 1 : 0;
  return len;
}
