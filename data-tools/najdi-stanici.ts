/**
 * Vyhledání stanice v souboru dat aplikace ../app/assets/stanice.json (vytváří ho update-data.ts).
 *
 * Použití (ve stejné složce jako update-data.ts):
 *   npx tsx najdi-stanici.ts Kobylisy
 *   npx tsx najdi-stanici.ts mustek        (diakritika a velikost písmen nevadí)
 *   npx tsx najdi-stanici.ts               (vypíše seznam všech stanic)
 *   npm run najdi -- kobylisy              (totéž přes zkratku v package.json)
 */
import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// cesta se počítá od složky se skriptem, takže nezáleží na tom, odkud se spustí
const FILE = join(dirname(fileURLToPath(import.meta.url)), "../app/assets/stanice.json");

type Entrance = {
  label: string;
  exit: string;
  type: "street" | "elevator" | "building";
  name: string;
  description: string;
  vestibule: string;
  lines: string;
  lat: number;
  lon: number;
};
type Station = { id: number; name: string; lines: string[]; entrances: Entrance[] };

// české názvy typů pro výpis
const TYPE_NAMES: Record<Entrance["type"], string> = { street: "ulice", elevator: "výtah", building: "budova" };

// "Můstek" -> "mustek", aby šlo hledat bez diakritiky
const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function main() {
  let stations: Station[];
  let dataUpdatedAt: string | null = null;
  try {
    const data = JSON.parse(await readFile(FILE, "utf8"));
    stations = data.stations;
    dataUpdatedAt = data.dataUpdatedAt ?? null;
  } catch {
    throw new Error(`Soubor ${relative(process.cwd(), FILE)} nenalezen. Nejdřív spusťte: npx tsx update-data.ts`);
  }

  if (dataUpdatedAt) console.log(`Data IPR k ${new Date(dataUpdatedAt).toLocaleDateString("cs-CZ")}`);

  const query = process.argv.slice(2).join(" ");
  if (!query) {
    console.log(`Stanice (${stations.length}):`);
    stations.forEach((s) => console.log(`  ${s.name} [${s.lines.join(", ")}] (${s.entrances.length} výstupů)`));
    return;
  }

  const found = stations.filter((s) => plain(s.name).includes(plain(query)));
  if (!found.length) {
    console.log(`Nic nenalezeno pro "${query}". Zkuste kratší část názvu nebo vypište všechny stanice.`);
    return;
  }

  for (const s of found) {
    console.log(`\n=== ${s.name} – linka ${s.lines.join(", ")} (${s.entrances.length} výstupů) ===`);
    const byVestibule = new Map<string, Entrance[]>();
    for (const e of s.entrances) {
      const key = e.vestibule || "(bez názvu vestibulu)";
      byVestibule.set(key, [...(byVestibule.get(key) ?? []), e]);
    }
    for (const [vestibule, list] of byVestibule) {
      console.log(`\n  Vestibul: ${vestibule}`);
      for (const e of list) {
        // číslo výstupu, a když chybí, původní označení (např. „(TRAM Červený Vrch)“)
        const mark = (e.exit || e.label || "–").padEnd(5);
        const type = TYPE_NAMES[e.type] ?? e.type;
        console.log(`    ${mark} ${type.padEnd(6)} ${e.description}  [linka ${e.lines}]  (${e.lat}, ${e.lon})`);
      }
    }
  }
}

main().catch((err) => {
  console.error("CHYBA:", err.message);
  process.exit(1);
});