#pragma once
// Cteni polohy zakladny ze zpravy RTCM 1005 (spolecne pro rover i testy na PC)
#include <stdint.h>
#include <stddef.h>

static uint32_t crc24q(const uint8_t *d, size_t n) {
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

static int64_t rtcmBits(const uint8_t *d, int pos, int len, bool sign) {
  uint64_t v = 0;
  for (int i = pos; i < pos + len; i++) v = (v << 1) | ((d[i >> 3] >> (7 - (i & 7))) & 1);
  if (sign && ((v >> (len - 1)) & 1)) v |= ~0ULL << len;
  return (int64_t)v;
}

static uint8_t fr[25];
static uint8_t frLen = 0;
static uint16_t frSkip = 0;

// Vola se pro kazdy bajt proudu RTCM. Vrati true, kdyz prave dokoncil platnou zpravu 1005.
static bool rtcmFeed(uint8_t b, double &x, double &y, double &z) {
  if (frSkip) { frSkip--; return false; }
  if (frLen == 0) { if (b == 0xD3) fr[frLen++] = b; return false; }
  fr[frLen++] = b;
  if (frLen == 2 && (b & 0xFC)) { frLen = 0; return false; }      // 6 rezervnich bitu musi byt 0
  if (frLen == 3) {
    uint16_t len = ((fr[1] & 0x03) << 8) | fr[2];
    if (len != 19) { frSkip = len + 3; frLen = 0; }              // jina zprava: preskocit telo a CRC
    return false;
  }
  if (frLen < 25) return false;
  frLen = 0;
  uint32_t crc = ((uint32_t)fr[22] << 16) | ((uint32_t)fr[23] << 8) | fr[24];
  if (crc24q(fr, 22) != crc) return false;
  if (rtcmBits(fr + 3, 0, 12, false) != 1005) return false;
  x = rtcmBits(fr + 3, 34, 38, true) * 0.0001;
  y = rtcmBits(fr + 3, 74, 38, true) * 0.0001;
  z = rtcmBits(fr + 3, 114, 38, true) * 0.0001;
  return true;
}
