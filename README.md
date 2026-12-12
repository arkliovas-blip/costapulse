# CostaPulse: nemokama versija kompiuteriui ir Android

## Vieša svetainė

[Atidaryti CostaPulse](https://arkliovas-blip.github.io/costapulse/)

Šią nuorodą galite nusiųsti draugui. GitHub prisijungimo ir veikiančio jūsų kompiuterio nereikia.

## GitHub Pages

1. Sukurkite **viešą** GitHub saugyklą, pavyzdžiui, `costapulse`.
2. Išskleiskite `CostaPulse-GitHub-Pages.zip` ir įkelkite **išskleistus failus** į saugyklos šaknį. Pats ZIP GitHub Pages svetainės nepaleidžia.
3. Saugykloje pasirinkite **Settings > Pages > Deploy from a branch > main > /(root)** ir išsaugokite.
4. Palaukite sėkmingo Pages diegimo. GitHub parodys tikrą svetainės adresą.
5. Nusiųskite draugui tą **HTTPS nuorodą**. Tinka kompiuterio ir Android naršyklei; Python, Docker ir jūsų kompiuterio nereikia.

Pakete yra tik vieši svetainės failai ir viešos marinų koordinatės. Nėra `.env`, API kredencialų, Python serverio, duomenų bazės, žurnalų ar virtualios aplinkos. GitHub Free planui su Pages naudokite viešą saugyklą.

## Įdiegimas

Android: atidarykite svetainę Chrome ir pasirinkite **Įdiegti programėlę / Add to Home screen**. Jei naršyklė pasiūlys diegimą, matysite ir CostaPulse mygtuką „Įdiegti programėlę“.

Kompiuteris: atidarykite HTTPS svetainę Chrome arba Edge ir naudokite naršyklės diegimo mygtuką. Diegimas priklauso nuo naršyklės ir įrenginio; pati svetainė veikia ir be diegimo. Tai PWA, **ne APK**.

## Duomenys ir apribojimai

- Orų ir jūros duomenys gaunami **tiesiogiai iš oficialių Open-Meteo API**, ne iš GitHub serverio.
- „Atnaujinti dabar“ iš karto pradeda visų 8 vietovių naują gavimą, apeidamas naršyklės talpyklą. Nesėkmingas gavimas nekeičia sėkmingo laiko.
- Talpykla laikoma kiekvienoje naršyklėje 30 min. Po klaidos jaunesni nei 24 val. paskutiniai sėkmingi duomenys išlieka su aiškiu įspėjimu. Prarastos / užblokuotos naršyklės saugyklos klaida rodoma; trūkstamos reikšmės nespėjamos.
- Atidarytoje matomoje programėlėje tikrinami automatiniai atnaujinimai kas 30 min.; po klaidos kartojama po 5 min. Android gali pristabdyti foninę kortelę.
- **Nėra nuolat veikiančio Python serverio ir garantuoto kasdienio 06:00 atnaujinimo uždarius programėlę.** GitHub Pages yra statinis hostingas. Tai sąmoningas nemokamos versijos apribojimas.
- Paskutinė sėkmė atnaujinimo skydelyje yra seniausias paskutinis sėkmingas gavimas tarp visų 8 vietovių. Atskirų vietovių ir pasirinktos vietovės laikai rodomi atskirai.
- Internetas būtinas naujoms prognozėms ir išoriniams Windy / Windguru įterpiniams. Neprisijungus galima parodyti anksčiau įkeltą sąsają ir dar galiojančią talpyklą; tai nėra nauji duomenys. „Best Boating Window“ nerikiuojamas iš atsarginės prognozės po klaidos.
- Open-Meteo nemokama API skirta nekomerciniam naudojimui, taikomi teikėjo limitai. Neatlikite dažnų pakartotinių atnaujinimų ir nelaikykite daug tos pačios programėlės kortelių atidarytų.
- Windy ir Windguru yra tik oficialūs papildomi įterpiniai, ne kortelių / grafikų duomenų šaltiniai. Jų prieinamumą ir turinį valdo teikėjas.
- Lietuvių kalba numatytoji; lieka anglų / ispanų kalbos, tamsi / šviesi tema, laivo planuoklė ir visi navigacijos apribojimai.

Tik prognozės gairės. Neatstoja oficialių jūrinių perspėjimų, uosto informacijos, jūrlapių ar kapitono sprendimo. Neskirta navigacijai.

## Paketo atnaujinimas kūrėjui

Projekto aplinkoje paleiskite:

```powershell
.\.venv\Scripts\python.exe build_web.py
```

Įkelkite naujai sugeneruotus svetainės failus į GitHub. Service worker versija skaičiuojama iš failų turinio; įdiegta PWA naują versiją gauna vėl atidarius po senų kortelių uždarymo.
