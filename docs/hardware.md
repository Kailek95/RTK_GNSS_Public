# Hardware a zprovoznění

Dvě jednotky: **základna** stojí na místě a vysílá korekce, **rover** je na výtyčce, podle korekcí počítá přesnou polohu a posílá ji do telefonu.

```text
ZÁKLADNA na stativu
  anténa -> LG290P (režim base) -> ESP8266
                                     |  ESP-NOW: korekce RTCM k roveru, příkazy z telefonu zpět
ROVER na výtyčce                     v
  anténa -> LG290P (režim rover) <-> ESP32
                                     |  Bluetooth LE: poloha a poloha základny, zpět příkazy
                                     v
                         TELEFON s aplikací Zaměřeno
```

## Stav

| Co | Stav |
| --- | --- |
| Spojení základna → rover → aplikace a příkazy zpět | vyzkoušeno na skutečných deskách ve zkušebním režimu, bez GNSS modulů |
| Aplikace | vyzkoušena v Chrome se simulací a s roverem ve zkušebním režimu |
| Provoz s moduly LG290P (ostrý režim, příkazy modulu, přesnost, dosah) | zatím nevyzkoušeno |

Zapojení modulů a příkazy pro ně vycházejí z dokumentace výrobců, ne z vlastního měření. Ber je jako výchozí bod a ověř si je.

## Součástky

| Kus | Součástka | Poznámka |
| --- | --- | --- |
| 2 | Modul GNSS Quectel LG290P na desce s USB-C a vyvedeným UART | Počítá se s deskou Waveshare LG290P GNSS RTK Module |
| 2 | Vícepásmová anténa GNSS (L1/L2/L5) | Bývá součástí sady s modulem |
| 1 | ESP32 WEMOS LOLIN32 Lite | Rover. Jiná deska ESP32 jde použít po úpravě pinů |
| 1 | ESP8266 Wemos D1 mini | Základna |
| 1 | LED a rezistor 330 Ω | Volitelně, kontrolka příjmu korekcí na roveru |
| 2 | Powerbanka | Napájení jednotek |
| 1 | Stativ pro základnu, výtyčka pro rover | Anténa základny má mít volný výhled na oblohu |

## Zapojení základny (ESP8266 Wemos D1 mini)

| LG290P | ESP8266 | K čemu |
| --- | --- | --- |
| TXD2 | GPIO13 (D7) | Korekce RTCM z modulu |
| RXD2 | GPIO2 (D4) | Příkazy z telefonu do modulu |
| 5V | 5V | Napájení modulu |
| GND | GND | Společná zem |

Pin GPIO15 (D8) nech volný, určuje režim startu desky.

## Zapojení roveru (ESP32 LOLIN32 Lite)

| LG290P | ESP32 | K čemu |
| --- | --- | --- |
| RXD2 | GPIO17 | Korekce RTCM do modulu |
| TXD3 | GPIO16 | Věty NMEA z modulu |
| GND | GND | Společná zem |

| Součástka | Pin | K čemu |
| --- | --- | --- |
| Vestavěná LED | GPIO22 | Svítí při RTK fixu |
| Externí LED přes 330 Ω | GPIO25 | Svítí, když přicházejí korekce |

Deska LOLIN32 Lite nemusí mít vyvedený pin 5V. Modul pak napájej zvlášť přes jeho USB-C; zem musí zůstat propojená.

Před propojením změř napětí na pinu TXD modulu proti zemi. Piny ESP32 a ESP8266 snesou jen 3,3 V.

## Nahrání firmwaru

Potřebuješ Arduino IDE.

### Rover

1. Boards Manager: nainstaluj „esp32 by Espressif Systems“ (verze 3.x).
2. Otevři `firmware/rover/rover.ino`. Soubor `rtcm1005.h` musí být ve stejné složce.
3. Tools → Board → esp32 → „WEMOS LOLIN32 Lite“.
4. Tools → Partition Scheme → „No OTA (2MB APP/2MB SPIFFS)“. S výchozím rozdělením se program nevejde.
5. Tools → Upload Speed → 115200.
6. Vyber port a nahraj.
7. Serial Monitor na 115200 baud, na desce stiskni RESET. Má vypsat „RTK-Rover bezi“.

### Základna

1. File → Preferences → Additional boards manager URLs: přidej `http://arduino.esp8266.com/stable/package_esp8266com_index.json`.
2. Boards Manager: nainstaluj „esp8266 by ESP8266 Community“.
3. Otevři `firmware/zakladna/zakladna.ino`. Soubor `rtcm_gen.h` musí být ve stejné složce.
4. Tools → Board → ESP8266 → „LOLIN(WEMOS) D1 R2 & mini“, vyber port a nahraj.
5. Serial Monitor na 115200 baud, RESET. Má vypsat „RTK-Zakladna bezi“ a každých 5 s počet odeslaných paketů.

## Zkouška bez GNSS modulů

Oba programy mají na začátku přepínač `#define TEST_SIM 1`. S hodnotou 1 fungují bez modulů:

- základna vysílá jednou za sekundu umělou zprávu s polohou základny,
- rover vyrábí simulovanou polohu a posílá ji do telefonu.

Postup:

1. Zapni obě desky.
2. Otevři aplikaci (viz README), karta Více → Připojit rover → „RTK-Rover“.
3. Aplikace ukáže polohu a nabídne založení základny. Serial Monitor roveru vypisuje řádek „ESP-NOW: zakladna …“ s počtem přijatých paketů.

Tím je ověřené rádio i Bluetooth dřív, než připojíš moduly.

## Ostrý provoz s moduly

1. V obou programech změň přepínač na `#define TEST_SIM 0` a nahraj je znovu. Základna pak používá sériový port pro modul a přes USB nic nevypisuje.
2. Modul základny přepni jednou do režimu základny. Připoj ho přes USB k počítači a v programu výrobce (QGNSS) pošli postupně:
   ```text
   $PQTMCFGRCVRMODE,W,2*29
   $PQTMSAVEPAR*5A
   $PQTMSRR*4B
   $PQTMCFGSVIN,W,1,300,15.0,0,0,0*0B
   $PQTMSAVEPAR*5A
   $PQTMSRR*4B
   ```
   Po zapnutí pak základna několik minut průměruje svou polohu a začne vysílat korekce.
3. Modul roveru nech v továrním nastavení.
4. Zapoj podle tabulek výše. Oba porty modulu mají mít rychlost 460800 Bd.
5. Postav základnu na pevné místo s výhledem na oblohu, zapni ji a počkej na zprůměrování.
6. Zapni rover a připoj aplikaci. Po náběhu fixu svítí vestavěná LED roveru a aplikace ukazuje „RTK fix“.

Polohu základny jde později zadat přesně z aplikace (karta Základna): načtením uložené polohy nebo zpřesněním podle geodetického bodu.

## Připravovaná sestava s dlouhým dosahem

Rádio ESP-NOW s anténami na deskách má krátký dosah. Chystá se proto druhá sestava, kde jsou na obou stranách desky ESP32 s konektorem pro externí anténu a rádio běží v režimu Long Range. Firmware pro ni je napsaný, ale zatím není přeložený ani vyzkoušený, proto v repozitáři není. Přibude sem, až projde zkouškou na deskách.

| Kus | Součástka | Poznámka |
| --- | --- | --- |
| 2 | LaskaKit ESP32-DEVKit V3.0, varianta IPEX | základna a rover; USB-C s převodníkem, nabíjení Li-Pol článku |
| 2 | Pigtail U.FL/IPEX1 → SMA Female, 15 cm | konektor SMA se šroubuje do stěny krabice |
| 1 | Anténa 2,4 GHz, 5 dBi, 19 cm, SMA Male | základna |
| 1–2 | Anténa 2,4 GHz, 3 dBi, 11,5 cm, SMA Male | rover |
| 2 | Instalační krabice ABS IP65 100 × 100 × 75 mm | pro každou jednotku jedna |
| 2 | Powerbanka | napájí desku ESP32 i modul LG290P |

Plánované zapojení (na této desce je na GPIO17 tlačítko, proto se vysílá přes GPIO27):

| LG290P | ESP32 základna | ESP32 rover |
| --- | --- | --- |
| TXD2 | GPIO16 | – |
| TXD3 | – | GPIO16 |
| RXD2 | GPIO27 | GPIO27 |
| GND | GND | GND |

Poznámky:

- Desku s konektorem pro anténu nezapínej bez připojené antény.
- Anténa s vyšším ziskem zvyšuje vyzářený výkon; hlídej limit pro pásmo 2,4 GHz a případně sniž vysílací výkon ve firmwaru.
- Modul LG290P chce 5 V. Li-Pol článek připojený k desce ESP32 napájí jen ji, proto se počítá s powerbankou.
- Dosah této sestavy zatím změřený není.

## Jak spolu jednotky mluví

**ESP-NOW (základna ↔ rover),** kanál Wi-Fi 1, bez šifrování:

| Směr | První bajt | Obsah |
| --- | --- | --- |
| Základna → rover | `R` | pořadové číslo (1 bajt) a až 240 bajtů dat RTCM, vysíláno všem |
| Rover → základna | `C` | text příkazu pro modul základny |

**Bluetooth LE (rover ↔ telefon),** zařízení „RTK-Rover“, služba Nordic UART:

| | UUID |
| --- | --- |
| Služba | `6E400001-B5A3-F393-E0A9-E50E24DCCA9E` |
| Telefon → rover (zápis) | `6E400002-B5A3-F393-E0A9-E50E24DCCA9E` |
| Rover → telefon (notifikace) | `6E400003-B5A3-F393-E0A9-E50E24DCCA9E` |

Rover posílá větu `GGA` pětkrát za sekundu, větu `RMC` jednou za sekundu a jednou za 5 s vlastní větu `$PBASE,X,Y,Z*CS` s polohou základny (ECEF v metrech), kterou čte ze zprávy RTCM 1005. Řádek z telefonu začínající `$` přepošle základně.

Pro odhad přesnosti a přehled družic posílá rover navíc:

| Věta | Jak často | Obsah |
| --- | --- | --- |
| `$PQTMEPE,2,N,E,D,2D,3D*CS` nebo `$GNGST` | 1× za sekundu, pokud ji modul vysílá | Odhad chyby polohy z modulu v metrech; rover ji jen přeposílá |
| `$PSATS,pdop,hdop,vdop,gU,gV,rU,rV,eU,eV,cU,cV,jU,jV*CS` | 1× za sekundu | DOP a počty použitých (U) a viditelných (V) družic pro GPS, GLONASS, Galileo, BeiDou a QZSS |
| `$PSKY,n,i,{S,prn,el,az,snr,u}…*CS` | dávka jednou za 5 s | Seznam družic pro mapku oblohy: systém, číslo, elevace, azimut, síla signálu, použitá (1) nebo ne (0); nejvýš 6 družic ve větě, `n` vět v dávce |

Věty `$PSATS` a `$PSKY` skládá rover sám z vět GSA a GSV modulu (soubor `nmea_sat.h`). Bez těchto vět aplikace měří dál, jen neukazuje odhad přesnosti a družice. Na skutečném modulu zatím vyzkoušené nejsou.

## Na co si dát pozor

- Rádio ESP-NOW má krátký dosah, v otevřeném terénu řádově desítky až nízké stovky metrů. Dosah s touto sestavou zatím změřený není.
- Přesnost v centimetrech platí vůči základně. Absolutní poloha je jen tak přesná, jak přesně je určená poloha základny.
- Měření je orientační a neslouží k vytyčení hranic pozemků s právní platností.
