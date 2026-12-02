// zakladna.ino – ESP8266 (Wemos D1 mini), balicek desek ESP8266
// Zakladna RTK: korekce RTCM z modulu LG290P vysila pres ESP-NOW, prikazy z roveru zapisuje do modulu.
//
// TEST_SIM 1 = zkusebni rezim bez GNSS modulu:
//   deska sama vyrabi zpravy RTCM (1005 s polohou zakladny + vypln) a vysila je roveru.
//   Seriovy port zustava na USB (115200) a vypisuje, co se deje, vcetne prikazu prijatych z roveru.
// TEST_SIM 0 = ostry provoz s modulem LG290P. Seriovy port patri modulu, ladici vypisy nejsou.
//
// Zapojeni (ostry provoz): TXD2 modulu -> GPIO13 (D7), RXD2 modulu <- GPIO2 (D4), 5V, GND. GPIO15 (D8) nechat volny.
// Pakety ESP-NOW: 'R' + poradove cislo + data RTCM (zakladna -> rover), 'C' + text prikazu (rover -> zakladna).
#define TEST_SIM 1

#include <ESP8266WiFi.h>
#include <espnow.h>
#include <user_interface.h>
#include "rtcm_gen.h"

#define GNSS_BAUD 460800
#define ESPNOW_CHANNEL 1

uint8_t everyone[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
uint8_t pkt[242];           // pkt[0] = 'R', pkt[1] = poradove cislo, dal data
size_t n = 2;
uint8_t seq = 0;
uint32_t lastByte = 0;
uint32_t sentPkts = 0;

void flushPkt() {
  if (n <= 2) return;
  pkt[0] = 'R';
  pkt[1] = seq++;
  esp_now_send(everyone, pkt, (int)n);
  sentPkts++;
  n = 2;
}

void addByte(uint8_t b) {
  pkt[n++] = b;
  lastByte = millis();
  if (n == sizeof(pkt)) flushPkt();
}

#if TEST_SIM
char cmdBuf[200];           // posledni prikaz z roveru, vypise se v loop()
volatile uint8_t cmdLen = 0;
uint8_t frame[320];

// Jednou za sekundu: zprava 1005 a 300 bajtu vyplne (dohromady 2 pakety).
void simTick() {
  static uint32_t lastSim = 0, lastInfo = 0;
  static uint8_t seed = 0;
  if (millis() - lastSim >= 1000) {
    lastSim = millis();
    size_t m = genMsg1005(frame, 4002020.1234, 1193760.5678, 4805000.9012);
    for (size_t i = 0; i < m; i++) addByte(frame[i]);
    m = genFiller(frame, 1077, 300, seed++);
    for (size_t i = 0; i < m; i++) addByte(frame[i]);
    flushPkt();
  }
  if (millis() - lastInfo >= 5000) {
    lastInfo = millis();
    Serial.printf("Odeslano paketu: %lu\n", (unsigned long)sentPkts);
  }
  if (cmdLen) {
    Serial.print("Prikaz z roveru: ");
    Serial.write((const uint8_t *)cmdBuf, cmdLen);
    if (cmdBuf[cmdLen - 1] != '\n') Serial.println();
    cmdLen = 0;
  }
}
#endif

// prikaz z telefonu: 'C' + text. V ostrem provozu se zapise do modulu.
void onRecv(uint8_t *mac, uint8_t *data, uint8_t len) {
  if (len < 2 || data[0] != 'C') return;
#if TEST_SIM
  uint8_t m = len - 1;
  if (m > sizeof(cmdBuf)) m = sizeof(cmdBuf);
  memcpy(cmdBuf, data + 1, m);
  cmdLen = m;
#else
  Serial1.write(data + 1, len - 1);
#endif
}

void setup() {
#if TEST_SIM
  Serial.begin(115200);
#else
  Serial.setRxBufferSize(4096);
  Serial.begin(GNSS_BAUD);
  Serial.swap();            // prijem na GPIO13 (D7), sem vede TXD2 modulu
  Serial1.begin(GNSS_BAUD); // vysilani na GPIO2 (D4), odtud vede RXD2 modulu
#endif

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  wifi_set_channel(ESPNOW_CHANNEL);
  int err = esp_now_init();
  esp_now_set_self_role(ESP_NOW_ROLE_COMBO);
  esp_now_add_peer(everyone, ESP_NOW_ROLE_COMBO, ESPNOW_CHANNEL, NULL, 0);
  esp_now_register_recv_cb(onRecv);

#if TEST_SIM
  Serial.println();
  Serial.print("RTK-Zakladna bezi, MAC ");
  Serial.println(WiFi.macAddress());
  Serial.println("Rezim: ZKOUSKA (simulovana data RTCM)");
  Serial.println(err == 0 ? "ESP-NOW: zapnuto, kanal 1" : "ESP-NOW: CHYBA pri zapnuti");
#else
  (void)err;
#endif
}

void loop() {
#if TEST_SIM
  simTick();
#else
  while (Serial.available()) addByte(Serial.read());
  if (millis() - lastByte > 20) flushPkt();
#endif
}
