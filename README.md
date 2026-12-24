# RTK_GNSS_Public

RTK GNSS znamená Real-Time Kinematic Global Navigation Satellite System (česky kinematické určování polohy v reálném čase pomocí globálních navigačních družicových systémů). Jde o metodu zpřesňování satelitní navigace na úroveň centimetrů v reálném čase.

Tento repozitář obsahuje podomácku postavenou sestavu pro zaměřování bodů: firmware základny a roveru, popis hardwaru a webovou aplikaci **Zaměřeno**, která běží přímo odtud přes GitHub Pages.

## Obsah

| Co | Kde |
| --- | --- |
| Aplikace Zaměřeno | kořen repozitáře (`index.html`, `js/`, `knihovny/`) |
| Firmware roveru (ESP32) | [`firmware/rover/`](firmware/rover/) |
| Firmware základny (ESP8266) | [`firmware/zakladna/`](firmware/zakladna/) |
| Součástky, zapojení a zprovoznění | [`docs/hardware.md`](docs/hardware.md) |

## Spuštění aplikace

Otevři v Chrome na Androidu nebo na počítači:

**https://kailek95.github.io/RTK_GNSS_Public/**

- Bez přijímače jde aplikace vyzkoušet: karta Více → Simulace → Spustit simulaci.
- S přijímačem: karta Více → Připojit rover → zařízení „RTK-Rover“. Je potřeba prohlížeč s Web Bluetooth (Chrome nebo Edge; iPhone ho nepodporuje).
- V nabídce Chrome jde aplikaci přidat na plochu. Po prvním otevření funguje i bez signálu, kromě mapových podkladů.

## Co umí

- Stav RTK fixu, poloha a vzdálenost od základny
- Zaměření bodu průměrem z 15 s, s popiskem, poznámkou a fotkami
- Obrana proti falešnému fixu: měření pod stromy samo počká na dost poloh s fixem, aplikace upozorní, když se poloha po výpadku fixu změnila, a po hodině připomene kontrolní měření
- Zaměření pásmem tam, kde není signál (pod stromem, u zdi): bod se spočítá z ručně zadaných délek od bodů zaměřených na volném místě, s odhadem chyby a upozorněním, když délky nesedí
- Odhad přesnosti v centimetrech, přehled družic s mapkou oblohy, nastavitelné hranice kvality měření
- Upozornění vibrací a tónem na ztrátu fixu, korekcí nebo spojení s roverem
- Kódy bodů s vlastními poli (strom, sloup, roh pozemku…), barevné značky v mapě
- Vzdálenost, směr a převýšení mezi body; linie a plochy s délkou a výměrou
- Měření v mapě: vzdálenost a plocha klepáním na libovolná místa nebo na zaměřené body, s odhadem chyby
- Záznam trasy při chůzi a vytyčení (navigace k zadanému bodu)
- Projekty s vlastními body a základnami; export jde znovu naimportovat
- Základny s označením B1, B2…; nová základna se založí jen po potvrzení uživatele
- Znovuzaměření bodu s porovnáním a historií
- Tři způsoby určení polohy základny a navázání základen přes společné body
- Mapa: letecká a základní mapa ČÚZK, katastrální mapa
- Export CSV, GeoJSON, GPX a ZIP s fotkami (souřadnice v ETRS89)

## Soukromí

Body, fotky a polohy základen se ukládají jen v prohlížeči zařízení, na kterém aplikaci používáš. Aplikace je nikam neodesílá. Ze sítě načítá jen mapové dlaždice a na vyžádání seznam geodetických bodů ze služeb ČÚZK.

## Stav

Spojení základna → rover → aplikace je vyzkoušené na skutečných deskách ve zkušebním režimu bez GNSS modulů. Provoz s moduly LG290P zatím vyzkoušený není. Připravuje se sestava s externími anténami a delším dosahem; podrobnosti v [`docs/hardware.md`](docs/hardware.md).

## Upozornění

Měření je orientační. Neslouží k vytyčení hranic pozemků s právní platností.

## Zdroje a licence

- Mapové podklady: Ortofoto ČR a Základní topografická mapa © ČÚZK; katastrální mapa ČÚZK – on-line, [podmínky poskytování síťových služeb ČÚZK](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx)
- Databáze bodových polí © ČÚZK
- Mapová knihovna [Leaflet](https://leafletjs.com) 1.9.4, licence BSD-2-Clause (`knihovny/leaflet/LICENSE`)
