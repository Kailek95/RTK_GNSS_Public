#pragma once
// Vyroba zkusebnich zprav RTCM (pro zkusebni rezim zakladny a testy na PC).
// Rozlozeni zpravy 1005 je stejne, jake cte rover v rtcm1005.h.
#include <stdint.h>
#include <stddef.h>
#include <math.h>

static uint32_t genCrc24q(const uint8_t *d, size_t n) {
  uint32_t crc = 0;
  for (size_t i = 0; i < n; i++) {
    crc ^= (uint32_t)d[i] << 16;
    for (int b = 0; b < 8; b++) {
      crc <<= 1;
      if (crc & 0x1000000) crc ^= 0x1864CFB;
    }
  }
  return crc & 0xFFFFFF;
}

static void genBits(uint8_t *p, int &pos, int len, int64_t v) {
  for (int i = len - 1; i >= 0; i--) {
    if ((v >> i) & 1) p[pos >> 3] |= 1 << (7 - (pos & 7));
    pos++;
  }
}

// Doplni hlavicku a CRC kolem tela dlouheho n bajtu, ktere uz lezi na out+3. Vrati delku ramce.
static size_t genFrame(uint8_t *out, size_t n) {
  out[0] = 0xD3;
  out[1] = (n >> 8) & 0x03;
  out[2] = n & 0xFF;
  uint32_t c = genCrc24q(out, n + 3);
  out[n + 3] = c >> 16;
  out[n + 4] = c >> 8;
  out[n + 5] = c;
  return n + 6;
}

// Zprava 1005 s polohou zakladny v ECEF (metry). out musi mit aspon 25 bajtu.
static size_t genMsg1005(uint8_t *out, double x, double y, double z) {
  uint8_t *p = out + 3;
  for (int i = 0; i < 19; i++) p[i] = 0;
  int pos = 0;
  genBits(p, pos, 12, 1005);
  genBits(p, pos, 12, 0);      // cislo stanice
  genBits(p, pos, 6, 0);       // ITRF
  genBits(p, pos, 4, 0xE);     // GPS, GLONASS, Galileo
  genBits(p, pos, 38, (int64_t)llround(x * 1e4));
  genBits(p, pos, 2, 0);
  genBits(p, pos, 38, (int64_t)llround(y * 1e4));
  genBits(p, pos, 2, 0);
  genBits(p, pos, 38, (int64_t)llround(z * 1e4));
  return genFrame(out, 19);
}

// Vyplnova zprava daneho typu s telem n bajtu (napodobuje objem skutecnych korekci).
// out musi mit aspon n + 6 bajtu.
static size_t genFiller(uint8_t *out, uint16_t type, size_t n, uint8_t seed) {
  uint8_t *p = out + 3;
  for (size_t i = 0; i < n; i++) p[i] = (uint8_t)(seed + i * 37);
  p[0] = type >> 4;
  p[1] = ((type & 15) << 4) | (p[1] & 15);
  return genFrame(out, n);
}
