// rover.ino – ESP32 (WEMOS LOLIN32 Lite), Arduino core 3.x
// Rover RTK: korekce z ESP-NOW do modulu, poloha z modulu do telefonu pres Bluetooth LE.
//
// TEST_SIM 1 = zkusebni rezim bez GNSS modulu:
//   deska sama vyrabi vety GGA, odhad chyby polohy (PQTMEPE) a umele vety GSA a GSV o druzicich
//   a posila do telefonu totez co v ostrem provozu.
//   Polohu zakladny si vymysli jen do chvile, nez zacnou chodit pakety ze skutecne zakladny;
//   pak posila polohu prectenou z jejich zprav 1005 (tim jde overit cela cesta zakladna -> rover -> telefon).
// TEST_SIM 0 = ostry provoz s modulem LG290P.
#define TEST_SIM 1

#include <WiFi.h>
#include <esp_now.h>
#include <BLEDevice.h>
#include <BLE2902.h>
#include "rtcm1005.h"
#include "nmea_sat.h"

#define GNSS_RX 16          // sem vede TXD3 modulu (NMEA)
#define GNSS_TX 17          // odtud vede RXD2 modulu (RTCM)
#define GNSS_BAUD 460800
#define LED_RTCM 25         // externi LED "korekce", sviti pri HIGH
#define LED_FIX 22          // vestavena LED desky LOLIN32 Lite, sviti pri LOW
#define NUS_SVC "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX  "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"   // telefon -> rover
#define NUS_TX  "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"   // rover -> telefon

HardwareSerial gnss(2);
BLECharacteristic *nusTx;
volatile bool bleOn = false;
volatile uint32_t lastRtcm = 0;
char line[160];             // veta GSV se ctyrmi druzicemi ma do 80 znaku, zbytek je rezerva
size_t len = 0;
uint32_t lastGga = 0, lastRmc = 0, lastEpe = 0, lastGst = 0, lastBaseSent = 0;
bool satSeen = false;       // uz prisla aspon jedna platna veta GSA nebo GSV

uint8_t baseMac[6];
volatile bool baseKnown = false, baseNew = false;
volatile double baseX, baseY, baseZ;
volatile uint32_t rxPkts = 0, rxLost = 0, rx1005 = 0, lastPkt = 0;   // pocitadla pro ladici vypis
volatile uint8_t lastSeq = 0;

char cmd[200] = {'C'};      // prikaz pro zakladnu: 'C' + radek z telefonu
size_t cmdLen = 1;

// Cteni polohy zakladny ze zpravy RTCM 1005 je v rtcm1005.h (testuje se i na PC).
// Cteni vet GSA a GSV a skladani souhrnu druzic PSATS a PSKY je v nmea_sat.h (take se testuje na PC).

// ---------- ESP-NOW: korekce ze zakladny
void onRecv(const esp_now_recv_info_t *info, const uint8_t *d, int count) {
  if (count < 3 || d[0] != 'R') return;
  if (!baseKnown) {
    memcpy(baseMac, info->src_addr, 6);
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, baseMac, 6);
    esp_now_add_peer(&peer);
    baseKnown = true;
  } else {
    rxLost += (uint8_t)(d[1] - lastSeq - 1);        // mezera v poradovych cislech = ztracene pakety
  }
  lastSeq = d[1];
  rxPkts++;
  lastPkt = millis();
  gnss.write(d + 2, count - 2);
  lastRtcm = millis();
  double x, y, z;
  for (int i = 2; i < count; i++)
    if (rtcmFeed(d[i], x, y, z)) { baseX = x; baseY = y; baseZ = z; baseNew = true; rx1005++; }
}

// ---------- Bluetooth
class ServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { bleOn = true; Serial.println("BLE: telefon pripojen"); }
  void onDisconnect(BLEServer *s) override { bleOn = false; Serial.println("BLE: odpojeno"); s->startAdvertising(); }
};

class RxCb : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    auto v = c->getValue();
    for (size_t i = 0; i < v.length(); i++) {
      char ch = v[i];
      if (cmdLen < sizeof(cmd)) cmd[cmdLen++] = ch;
      if (ch == '\n') {
        Serial.print("BLE prikaz: ");
        Serial.write((const uint8_t *)cmd + 1, cmdLen - 1);
        if (baseKnown && cmdLen > 2 && cmd[1] == '$') esp_now_send(baseMac, (uint8_t *)cmd, cmdLen);
        cmdLen = 1;
      }
    }
  }
};

void bleSend(const char *s, size_t n) {
  if (!bleOn) return;
  for (size_t i = 0; i < n; i += 20) {  // 20 B se vejde do kazdeho BLE spojeni
    nusTx->setValue((uint8_t *)s + i, min((size_t)20, n - i));
    nusTx->notify();
    delay(5);
  }
}

uint8_t nmeaSum(const char *body) {
  uint8_t cs = 0;
  for (const char *p = body; *p; p++) cs ^= *p;
  return cs;
}

void sendBase() {
  char body[80], out[96];
  snprintf(body, sizeof(body), "PBASE,%.4f,%.4f,%.4f", (double)baseX, (double)baseY, (double)baseZ);
  int n = snprintf(out, sizeof(out), "$%s*%02X\r\n", body, nmeaSum(body));
  bleSend(out, n);
}

void sendBody(const char *body) {         // doplni '$', kontrolni soucet a konec radku
  char out[SAT_BODY + 8];
  int n = snprintf(out, sizeof(out), "$%s*%02X\r\n", body, nmeaSum(body));
  bleSend(out, n);
}

// ---------- vety NMEA z modulu
char fixQuality(const char *s) {          // znak za 6. carkou vety GGA
  for (int commas = 0; *s; s++)
    if (*s == ',' && ++commas == 6) return s[1];
  return '0';
}

// Do telefonu jde GGA 5x za sekundu a RMC, PQTMEPE a GST jednou za sekundu.
// GSA a GSV se neposilaji; ctou se a rover z nich sklada vety PSATS a PSKY.
void handleLine() {
  const char *typ = line + 3;               // typ vety za dvoupismennym oznacenim zdroje
  if (!strncmp(typ, "GSA", 3) || !strncmp(typ, "GSV", 3)) {
    if (satFeed(line)) satSeen = true;
    return;
  }
  bool gga = !strncmp(typ, "GGA", 3);
  uint32_t *last;
  if (gga) last = &lastGga;
  else if (!strncmp(typ, "RMC", 3)) last = &lastRmc;
  else if (!strncmp(line, "$PQTMEPE", 8)) last = &lastEpe;
  else if (!strncmp(typ, "GST", 3)) last = &lastGst;
  else return;
  if (gga) digitalWrite(LED_FIX, fixQuality(line) == '4' ? LOW : HIGH);   // LED sviti pri LOW
  if (millis() - *last < (gga ? 190u : 900u)) return;
  *last = millis();
  bleSend(line, len);
}

#if TEST_SIM
// Druzice pro zkusebni rezim. use: 2 = v reseni vzdy, 1 = jen pri RTK fixu, 0 = jen viditelna.
struct SimSat { uint8_t sys, prn; int8_t el; int16_t az; int8_t snr; uint8_t use; };
static const SimSat simSats[] = {
  {1, 5, 62, 140, 46, 2}, {1, 7, 35, 60, 42, 2}, {1, 13, 48, 290, 44, 2}, {1, 14, 22, 200, 38, 1},
  {1, 15, 8, 95, 27, 0}, {1, 20, 71, 30, 47, 2}, {1, 30, 15, 310, 33, 1},
  {2, 66, 40, 75, 41, 2}, {2, 67, 64, 330, 43, 2}, {2, 76, 25, 250, 36, 1}, {2, 82, 11, 20, 29, 0},
  {3, 2, 55, 110, 45, 2}, {3, 3, 30, 45, 40, 2}, {3, 8, 67, 260, 46, 2}, {3, 15, 18, 170, 35, 1},
  {3, 25, 44, 315, 42, 2}, {3, 36, 9, 230, 28, 0},
  {4, 19, 58, 85, 45, 2}, {4, 20, 33, 150, 41, 2}, {4, 23, 72, 300, 47, 2}, {4, 29, 26, 40, 38, 2},
  {4, 36, 47, 215, 43, 1}, {4, 37, 14, 340, 31, 1}, {4, 46, 6, 125, 26, 0},
  {5, 2, 12, 70, 30, 0},
};
static const char *const simTalker[] = {"", "GP", "GL", "GA", "GB", "GQ"};

void simFeed(const char *body) {          // umela veta GSA nebo GSV stejnou cestou jako z modulu
  char s[112];
  snprintf(s, sizeof(s), "$%s*%02X", body, nmeaSum(body));
  if (satFeed(s)) satSeen = true;
}

// Jednou za sekundu: vety GSA a GSV pro vsechny systemy (druhe pasmo jen u druzic se sudym cislem)
// a odhad chyby polohy PQTMEPE. Pri floatu je v reseni mene druzic a horsi DOP.
void simSatTick(bool fix) {
  const int count = sizeof(simSats) / sizeof(simSats[0]);
  char b[100];
  for (int sys = 1; sys <= 5; sys++) {
    int n = snprintf(b, sizeof(b), "GNGSA,A,3"), used = 0;
    for (int i = 0; i < count; i++)
      if (simSats[i].sys == sys && simSats[i].use >= (fix ? 1 : 2) && used < 12) {
        n += snprintf(b + n, sizeof(b) - n, ",%02d", simSats[i].prn);
        used++;
      }
    for (; used < 12; used++) n += snprintf(b + n, sizeof(b) - n, ",");
    snprintf(b + n, sizeof(b) - n, ",%s,%d", fix ? "1.2,0.6,1.0" : "2.9,1.6,2.4", sys);
    simFeed(b);
    for (int band = 0; band < 2; band++) {
      int total = 0, sent = 0;
      for (int i = 0; i < count; i++)
        if (simSats[i].sys == sys && !(band && (simSats[i].prn & 1))) total++;
      for (int i = 0; i < count; i++) {
        if (simSats[i].sys != sys || (band && (simSats[i].prn & 1))) continue;
        if (sent % 4 == 0) n = snprintf(b, sizeof(b), "%sGSV,%d,%d,%02d", simTalker[sys], (total + 3) / 4, sent / 4 + 1, total);
        n += snprintf(b + n, sizeof(b) - n, ",%02d,%02d,%03d,%02d", simSats[i].prn, simSats[i].el, simSats[i].az,
                      simSats[i].snr - band * 5 + (int)random(-1, 2));
        if (++sent % 4 == 0 || sent == total) {
          snprintf(b + n, sizeof(b) - n, ",%d", band ? 7 : 1);
          simFeed(b);
        }
      }
    }
  }
  // PQTMEPE,2,<sever>,<vychod>,<dolu>,<2D>,<3D> v metrech
  double north = (fix ? random(8, 14) : random(75, 200)) / 1000.0;
  double east = (fix ? random(8, 14) : random(75, 200)) / 1000.0;
  double down = (fix ? random(20, 31) : random(150, 300)) / 1000.0;
  double h2 = north * north + east * east;
  snprintf(b, sizeof(b), "PQTMEPE,2,%.3f,%.3f,%.3f,%.3f,%.3f", north, east, down, sqrt(h2), sqrt(h2 + down * down));
  len = snprintf(line, sizeof(line), "$%s*%02X\r\n", b, nmeaSum(b));
  handleLine();
}

// Zkusebni rezim: 10 s RTK fix, 5 s float, dokola. Poloha se chveje o par milimetru.
void simTick() {
  static uint32_t lastSim = 0, lastSimBase = 0, lastSimSat = 0;
  if (millis() - lastSim < 200) return;
  lastSim = millis();
  uint32_t t = millis() / 1000;
  bool fix = (t % 15) < 10;
  if (millis() - lastSimSat >= 1000) {
    lastSimSat = millis();
    simSatTick(fix);
  }
  long jit = fix ? random(-3, 4) : random(-80, 81);   // jednotka 1e-7 minuty
  char body[110];
  snprintf(body, sizeof(body), "GNGGA,%02u%02u%02u.%02u,4911.%07ld,N,01636.%07ld,E,%c,%d,0.6,287.42,M,44.30,M,%s,0000",
           (unsigned)((t / 3600) % 24), (unsigned)((t / 60) % 60), (unsigned)(t % 60), (unsigned)((millis() % 1000) / 10),
           7074070L + jit, 4792590L - jit, fix ? '4' : '5', fix ? 31 : 19, fix ? "0.8" : "1.6");
  len = snprintf(line, sizeof(line), "$%s*%02X\r\n", body, nmeaSum(body));
  handleLine();
  bool realBase = lastPkt && millis() - lastPkt < 10000;   // chodi pakety ze skutecne zakladny
  if (!realBase && millis() - lastSimBase > 5000) {
    lastSimBase = millis();
    baseX = 4002015.8373; baseY = 1193753.6564; baseZ = 4805009.7151;
    baseNew = true;
    lastRtcm = millis();                             // LED korekce sviti i ve zkousce
  }
}
#endif

void setup() {
  Serial.begin(115200);
  pinMode(LED_RTCM, OUTPUT);
  pinMode(LED_FIX, OUTPUT);
  digitalWrite(LED_FIX, HIGH);                       // zhasnuto
  gnss.setRxBufferSize(4096);
  gnss.begin(GNSS_BAUD, SERIAL_8N1, GNSS_RX, GNSS_TX);

  WiFi.mode(WIFI_STA);
  esp_now_init();
  esp_now_register_recv_cb(onRecv);

  BLEDevice::init("RTK-Rover");
  BLEServer *srv = BLEDevice::createServer();
  srv->setCallbacks(new ServerCb());
  BLEService *svc = srv->createService(NUS_SVC);
  nusTx = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  nusTx->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(NUS_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCb());
  svc->start();
  BLEDevice::getAdvertising()->addServiceUUID(NUS_SVC);
  BLEDevice::startAdvertising();

  Serial.print("RTK-Rover bezi, MAC ");
  Serial.println(WiFi.macAddress());
  Serial.println(TEST_SIM ? "Rezim: ZKOUSKA (simulovana data)" : "Rezim: ostry provoz");
}

void loop() {
#if TEST_SIM
  simTick();
#else
  while (gnss.available()) {
    char c = gnss.read();
    if (c == '$') len = 0;
    if (len < sizeof(line) - 1) line[len++] = c;
    if (c == '\n') {
      line[len] = 0;
      if (len > 6) handleLine();
      len = 0;
    }
  }
#endif
  if (baseNew && millis() - lastBaseSent > 5000) {
    baseNew = false;
    lastBaseSent = millis();
    sendBase();
  }

  // souhrn druzic: PSATS jednou za sekundu, seznam PSKY jednou za 5 s (po jedne vete, at neblokuje GGA)
  static uint32_t lastStats = 0, lastSky = 0, lastSkyPart = 0;
  static int skyIdx = 0, skyCount = 0;
  char body[SAT_BODY];
  if (millis() - lastStats >= 1000) {
    lastStats = millis();
    satTick();                                       // zastarani druzic, ktere uz modul nehlasi
    if (satSeen) {
      satBuildStats(body, sizeof(body));
      sendBody(body);
    }
  }
  if (satSeen && !skyIdx && millis() - lastSky >= 5000) {
    lastSky = millis();
    skyCount = satSkyCount();
    skyIdx = 1;
  }
  if (skyIdx && millis() - lastSkyPart >= 100) {
    lastSkyPart = millis();
    satBuildSky(skyIdx, skyCount, body, sizeof(body));
    sendBody(body);
    if (++skyIdx > skyCount) skyIdx = 0;
  }
  digitalWrite(LED_RTCM, millis() - lastRtcm < 3000);

  static uint32_t lastInfo = 0;                      // ladici vypis prijmu ze zakladny
  if (rxPkts && millis() - lastInfo > 5000) {
    lastInfo = millis();
    Serial.printf("ESP-NOW: zakladna %02X:%02X:%02X:%02X:%02X:%02X, paketu %lu, ztraceno %lu, zprav 1005: %lu, poloha %.4f %.4f %.4f\n",
                  baseMac[0], baseMac[1], baseMac[2], baseMac[3], baseMac[4], baseMac[5],
                  (unsigned long)rxPkts, (unsigned long)rxLost, (unsigned long)rx1005,
                  (double)baseX, (double)baseY, (double)baseZ);
  }
}
