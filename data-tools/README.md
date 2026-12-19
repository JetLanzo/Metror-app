# data-tools – datový skript aplikace Metror

Skript `update-data.ts` stáhne otevřená data IPR Praha o vstupech do metra, vyčistí je, opraví známé chyby, převezme polohy výstupů z OpenStreetMap, doplní odvozené údaje a uloží je do souboru **`../app/assets/stanice.json`**, který načítá aplikace. Jiná kopie dat v projektu není.

## Příprava

Je zapotřebí Node.js 18 nebo novější. Ve složce `data-tools` jednou nainstalujte závislosti:

```
npm install
```

## Spuštění

Všechny příkazy se spouštějí ve složce `data-tools`.

| Příkaz | Co dělá |
| --- | --- |
| `npm run update-data` | zpracuje lokální soubor `vstupy.geojson` a uložené polohy z OSM (`osm-vstupy.json`) |
| `npm run update-data:live` | stáhne aktuální data ze serveru IPR i aktuální polohy z OSM |
| `npm run update-osm` | jako `update-data`, ale polohy z OSM stáhne znovu |
| `npm run update-data -- --report` | jako první, navíc vypíše každou úpravu textu a každou ruční opravu |
| `npm run inspect` | jen vypíše sloupce a ukázkový záznam zdrojových dat, nic neukládá |
| `npm run najdi -- mustek` | vypíše výstupy stanice z `stanice.json` (diakritika ani velikost písmen nevadí) |
| `npm run najdi` | vypíše seznam všech stanic |

Skript soubor přepíše jen tehdy, když se data opravdu změnila, a vypíše, které výstupy přibyly, zmizely nebo se změnily. Na konci vždy vypíše **souhrn**. Když je v řádku „Upozornění“ víc než obvykle, projdi výpis nad souhrnem.

## Co skript dělá

1. **Načtení:** stáhne data ze služby IPR (ArcGIS FeatureServer, formát GeoJSON) nebo přečte lokální soubor a zkontroluje, že odpověď je úplná.
2. **Čištění textů:** automaticky opraví formální chyby: mezery navíc, chybějící mezery za čárkou a tečkou, mezery před interpunkcí a zdvojený prefix „E1 E1“. Obsah textů nemění.
3. **Ruční opravy:** použije opravy ze souboru `opravy.json` (viz níže).
4. **Číslo výstupu:** z označení vezme jen číslo výstupu (`E2 (B)` → `E2`).
5. **Typ záznamu:** rozliší východ na ulici, samostatný výtah a vstup do budovy.
6. **Polohy z OpenStreetMap:** spáruje výstupy s uzly OSM přes `ref:PID` a převezme jejich polohu (viz níže).
7. **Odvozené údaje:** linky, střed a hranice stanice.
8. **Kontroly:** souřadnice v Praze, dostatečný počet stanic, duplicity, sdílené kódy výstupů.
9. **Datum dat:** zjistí z popisu vrstvy IPR, kdy byla data naposledy upravena.
10. **Uložení a souhrn.**

## Polohy z OpenStreetMap

Podkladová mapa aplikace se kreslí z dat OpenStreetMap. Aby body výstupů seděly s nakreslenými budovami a ulicemi (a nebyly vedle ikon vstupů z mapy), zobrazuje aplikace výstupy v poloze z OSM:

- Skript stáhne z Overpass API všechny uzly `railway=subway_entrance` s tagem `ref:PID` v Praze a uloží odpověď do `osm-vstupy.json`. Při dalších spuštěních tento soubor použije, dokud se nespustí `npm run update-osm` (přepínač `--osm-update`). Když stažení selže, použije se dříve uložený soubor.
- Výstupy se párují přes `ref:PID` (pole `ref`, např. `U1072S1E102`). Z OSM se bere **jen poloha**, všechny ostatní údaje zůstávají z IPR.
- Původní poloha z IPR zůstává v polích `iprLat` a `iprLon`, vzdálenost obou poloh v poli `osmDistance`.
- Poloha zůstane z IPR, když výstup v OSM chybí, když má jeho kód v IPR víc záznamů (Jinonice) nebo když má v OSM víc uzlů.
- Když se poloha z OSM liší od IPR o víc než 15 m, skript ji použije, ale vypíše upozornění k ověření na místě.
- Pro jednotlivý výstup lze polohu vrátit na IPR opravou v `opravy.json` (pole `positionSource`).

## Ruční opravy (`opravy.json`)

Chyby v obsahu, například překlepy nebo prohozené údaje, nejde opravit automaticky. Jsou proto v souboru `opravy.json`, každá s důvodem, např.:

```json
{ "id": 3645, "field": "description", "find": "Nároní", "replace": "Národní", "reason": "překlep (Národní divadlo)" }
```

- `id`: `objectid` záznamu ze zdrojových dat,
- `field`: pole, které se opravuje: `vestibule`, `label`, `name`, `description`, `type`, `positionSource` nebo `code` (kód výstupu; jeho oprava změní i `ref` pro párování s OSM),
- `find` → `replace`: text, který se nahradí. Prázdné `find` znamená, že pole je prázdné a vyplní se hodnotou `replace`. U pole `type` je `find` typ určený pravidly a `replace` správný typ, u pole `positionSource` obdobně `osm` nebo `ipr`,
- `reason`: proč oprava existuje (skript ji jen vypisuje).

Opravy se provádějí až po automatickém čištění, `find` proto musí odpovídat už vyčištěnému textu. Když se oprava nepoužije (záznam zmizel nebo IPR text změnilo, třeba chybu opravilo samo), skript na to upozorní. Když je oprava zapsaná chybně, skript skončí s chybou a řekne, která to je.

## Struktura `stanice.json`

### Celý soubor

| Pole | Význam |
| --- | --- |
| `generatedAt` | kdy běžel skript (ISO datum a čas) |
| `dataUpdatedAt` | kdy IPR naposledy upravilo data (z popisu vrstvy na serveru) |
| `source` | odkud data pocházejí (adresa služby nebo název lokálního souboru) |
| `attribution` | licence souboru (ODbL 1.0) a seznam zdrojů s licencemi a odkazy, které je nutné uvádět |
| `stations` | seznam stanic, seřazený podle české abecedy |

### Stanice

| Pole | Význam |
| --- | --- |
| `id` | číslo stanice (`uzel_cislo`) |
| `name` | název stanice |
| `lines` | linky ve stanici, např. `["A", "B"]` |
| `center` | `{ lat, lon }`, průměr poloh výstupů (pro vycentrování mapy) |
| `bounds` | `[západ, jih, východ, sever]`, nejmenší obdélník se všemi výstupy stanice |
| `entrances` | seznam výstupů, seřazený podle vestibulu a označení |

`center` a `bounds` jsou spočtené jen z poloh výstupů, nejsou to obrysy stanice. U stanic s jediným výstupem je `bounds` bod.

### Výstup

| Pole | Význam |
| --- | --- |
| `id` | `objectid` ze zdrojových dat (podle něj se zapisují ruční opravy) |
| `code` | kód výstupu (`vst_kod`) |
| `ref` | klíč pro párování s OpenStreetMap, stejný jako tag `ref:PID`, např. `U1072S1E102` |
| `label` | původní označení z IPR, např. `E2 (A)` nebo `(TRAM Červený Vrch)` |
| `exit` | jen číslo výstupu, např. `E2`; prázdné, když výstup číslo nemá |
| `type` | `street` (východ na ulici), `elevator` (výtah), `building` (vstup do budovy) |
| `name` | krátký název výstupu |
| `description` | popis, kam výstup vede (nejcennější údaj) |
| `vestibule` | název vestibulu |
| `lines` | linky, ze kterých je výstup dostupný, např. `A,B` |
| `elevator` | hodnota sloupce `vst_vytah` (0–2, význam není zdokumentován) |
| `closedFrom`, `closedTo` | dočasné uzavření; v datech IPR zatím vždy prázdné |
| `lat`, `lon` | zobrazovaná poloha (WGS84), z OSM nebo z IPR podle `positionSource` |
| `positionSource` | `osm` nebo `ipr` – odkud je zobrazovaná poloha |
| `iprLat`, `iprLon` | původní poloha z IPR |
| `osmDistance` | vzdálenost polohy z OSM od IPR v metrech; `null`, když výstup v OSM nebyl nalezen |

### Jak se určuje typ

1. `building`: označení „(Obchodní centrum)“, „(Lidl)“ nebo „(P+R)“, nebo podlaží v popisu,
2. `elevator`: záznam nemá schody ani eskalátory, ale má výtah, nebo je „výtah“ či „lift“ v označení nebo názvu,
3. `street`: všechno ostatní, včetně autobusových stání a vstupů z nádražních hal.

Výjimky jsou zapsané v `opravy.json`.

### Proč se nic neslučuje

Záznamy se stejným popisem nejsou duplicity. Jde o různá místa téhož výstupu (schody, eskalátor, výtah, rampa), která mají kód ve tvaru X a X1 (např. Můstek E8: 108 a 1081). Skript upozorní jen na skutečnou duplicitu: shodné záznamy téže stanice blíž než 5 m.

## Známá omezení dat

- Data **nezachycují dočasná uzavření** výstupů (výluky, rekonstrukce). Aplikace by měla zobrazit datum dat a upozornění.
- Na přestupních stanicích (Můstek, Florenc) mají linky vlastní řady čísel výstupů; odliší je vestibul.
- Dva výstupy v Jinonicích sdílejí stejný kód (konkrétně `U685S1E1`), párování s OSM tam není jednoznačné.
- Při zpracování lokálního souboru se datum úpravy zjišťuje ze serveru, takže lokální soubor může být starší.

## Zdroj a licence

- Údaje o výstupech: [IPR Praha – Pražská integrovaná doprava – vstupy do metra](https://lkod.cz/catalog/praha/datasets/https%3A%2F%2Fapi.lkod.cz%2Flod%2F03bdf7d6-a255-4e22-83f9-4b17b6822602%2Fcatalog%2F11068fe3-0a50-4df8-a703-0458a12478d0), licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Polohy výstupů: © přispěvatelé [OpenStreetMap](https://www.openstreetmap.org/copyright), licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Protože `app/assets/stanice.json` obsahuje polohy převzaté z OSM, je odvozenou databází podle ODbL a **zveřejňuje se pod licencí [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)**. Totéž platí pro uloženou odpověď `osm-vstupy.json`. Licence kódu tím není dotčena. Při zobrazení dat je nutné uvádět „© přispěvatelé OpenStreetMap“ a IPR Praha, údaje jsou proto i v poli `attribution`.
