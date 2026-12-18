# Repozitář pro vyvíjený studenstký projekt - mobilní aplikace pro usnadnění orientace v pražském metru.

## Instrukce pro spuštění skriptu:

Skript update-data.ts stáhne otevřená data o vstupech do metra, zkontroluje je a převede do souboru stanice.json, který používá aplikace. Je zapotřebí mít stažený Node.js 18 nebo novější.

Všechny příkazy spouštějte ve složce data-tools.

### Použití

`npx tsx update-data.ts`

Stáhne data přímo ze služby IPR, zkontroluje je a uloží do src/data/stanice.json.

`npx tsx update-data.ts vstupy.geojson`

Použije místo stažení lokální soubor GeoJSON (nebo libovolnou adresu https://...).

`npx tsx update-data.ts --inspect`

Nic neukládá, jen vypíše počet záznamů, názvy sloupců a ukázkový záznam. Hodí se, když IPR změní strukturu dat.

`npx tsx najdi-stanici.ts Mustek`

Vypíše výstupy stanice z stanice.json. Bez argumentu vypíše seznam všech stanic.

Seznam se uloží pouze pokud pokud se data změnila oproti uložené verzi nebo nebyl doteď vygenerován.

---

Další informace se nachází v analýze výstupu 1.
