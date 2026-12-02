// rover.ino – ESP32 (WEMOS LOLIN32 Lite), Arduino core 3.x
// Rover RTK: korekce z ESP-NOW do modulu, poloha z modulu do telefonu pres Bluetooth LE.
//
// TEST_SIM 1 = zkusebni rezim bez GNSS modulu:
//   deska sama vyrabi vety GGA a posila je do telefonu.
//   Polohu zakladny si vymysli jen do chvile, nez zacnou chodit pakety ze skutecne zakladny;
//   pak posila polohu prectenou z jejich zprav 1005 (tim jde overit cela cesta zakladna -> rover -> telefon).
// TEST_SIM 0 = ostry provoz s modulem LG290P.
#define TEST_SIM 1

#include <WiFi.h>
#include <esp_now.h>
#include <BLEDevice.h>
#include <BLE2902.h>
#include "rtcm1005.h"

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
char line[128];
size_t len = 0;
uint32_t lastGga = 0, lastRmc = 0, lastBaseSent = 0;

uint8_t baseMac[6];
volatile bool baseKnown = false, baseNew = false;
volatile double baseX, baseY, baseZ;
volatile uint32_t rxPkts = 0, rxLost = 0, rx1005 = 0, lastPkt = 0;   // pocitadla pro ladici vypis
volatile uint8_t lastSeq = 0;

char cmd[200] = {'C'};      // prikaz pro zakladnu: 'C' + radek z telefonu
size_t cmdLen = 1;

// Cteni polohy zakladny ze zpravy RTCM 1005 je v rtcm1005.h (testuje se i na PC).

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

// ---------- vety NMEA z modulu
char fixQuality(const char *s) {          // znak za 6. carkou vety GGA
  for (int commas = 0; *s; s++)
    if (*s == ',' && ++commas == 6) return s[1];
  return '0';
}

void handleLine() {
  bool gga = !strncmp(line + 3, "GGA", 3);
  bool rmc = !strncmp(line + 3, "RMC", 3);
  if (!gga && !rmc) return;
  if (gga) digitalWrite(LED_FIX, fixQuality(line) == '4' ? LOW : HIGH);   // LED sviti pri LOW
  uint32_t &last = gga ? lastGga : lastRmc;   // do telefonu 5x za sekundu
  if (millis() - last < 190) return;
  last = millis();
  bleSend(line, len);
}

#if TEST_SIM
// Zkusebni rezim: 10 s RTK fix, 5 s float, dokola. Poloha se chveje o par milimetru.
void simTick() {
  static uint32_t lastSim = 0, lastSimBase = 0;
  if (millis() - lastSim < 200) return;
  lastSim = millis();
  uint32_t t = millis() / 1000;
  bool fix = (t % 15) < 10;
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
