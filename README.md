# RTK_GNSS_Public

RTK GNSS znamená Real-Time Kinematic Global Navigation Satellite System (česky kinematické určování polohy v reálném čase pomocí globálních navigačních družicových systémů). Jde o metodu zpřesňování satelitní navigace na úroveň centimetrů v reálném čase.

Tento repozitář obsahuje webovou aplikaci **Body** pro zaměřování bodů podomácku postaveným přijímačem RTK. Slouží jen k jejímu vystavení přes GitHub Pages.

## Spuštění

Otevři v Chrome na Androidu nebo na počítači:

**https://kailek95.github.io/RTK_GNSS_Public/**

- Bez přijímače jde aplikace vyzkoušet: karta Více → Simulace → Spustit simulaci.
- S přijímačem: karta Více → Připojit rover → zařízení „RTK-Rover“. Je potřeba prohlížeč s Web Bluetooth (Chrome nebo Edge; iPhone ho nepodporuje).
- V nabídce Chrome jde aplikaci přidat na plochu. Po prvním otevření funguje i bez signálu, kromě mapových podkladů.

## Co umí

- Stav RTK fixu, poloha a vzdálenost od základny
- Zaměření bodu průměrem z 15 s, s popiskem, poznámkou a fotkami
- Základny s označením B1, B2…; nová základna se založí jen po potvrzení uživatele
- Znovuzaměření bodu s porovnáním a historií
- Tři způsoby určení polohy základny a navázání základen přes společné body
- Mapa: letecká a základní mapa ČÚZK, katastrální mapa
- Export CSV, GeoJSON a ZIP s fotkami (souřadnice v ETRS89)

## Soukromí

Body, fotky a polohy základen se ukládají jen v prohlížeči zařízení, na kterém aplikaci používáš. Aplikace je nikam neodesílá. Ze sítě načítá jen mapové dlaždice a na vyžádání seznam geodetických bodů ze služeb ČÚZK.

## Upozornění

Měření je orientační. Neslouží k vytyčení hranic pozemků s právní platností.

## Zdroje a licence

- Mapové podklady: Ortofoto ČR a Základní topografická mapa © ČÚZK; katastrální mapa ČÚZK – on-line, [podmínky poskytování síťových služeb ČÚZK](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx)
- Databáze bodových polí © ČÚZK
- Mapová knihovna [Leaflet](https://leafletjs.com) 1.9.4, licence BSD-2-Clause (`knihovny/leaflet/LICENSE`)
