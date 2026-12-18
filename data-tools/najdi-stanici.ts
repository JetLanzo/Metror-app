/**
 * Vyhledání stanice v souboru dat aplikace ../app/assets/stanice.json (vytváří ho update-data.ts).
 *
 * Použití (ve stejné složce jako update-data.ts):
 *   npx tsx najdi-stanici.ts Kobylisy
 *   npx tsx najdi-stanici.ts mustek        (diakritika a velikost písmen nevadí)
 *   npx tsx najdi-stanici.ts               (vypíše seznam všech stanic)
 */
import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// cesta se počítá od složky se skriptem, takže nezáleží na tom, odkud se spustí
const FILE = join(dirname(fileURLToPath(import.meta.url)), "../app/assets/stanice.json");

type Entrance = {
  label: string;
  name: string;
  description: string;
  vestibule: string;
  lines: string;
  lat: number;
  lon: number;
};
type Station = { id: number; name: string; entrances: Entrance[] };

// "Můstek" -> "mustek", aby šlo hledat bez diakritiky
const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function main() {
  let stations: Station[];
  try {
    stations = JSON.parse(await readFile(FILE, "utf8")).stations;
  } catch {
    throw new Error(`Soubor ${relative(process.cwd(), FILE)} nenalezen. Nejdřív spusťte: npx tsx update-data.ts`);
  }

  const query = process.argv.slice(2).join(" ");
  if (!query) {
    console.log(`Stanice (${stations.length}):`);
    stations.forEach((s) => console.log(`  ${s.name} (${s.entrances.length} výstupů)`));
    return;
  }

  const found = stations.filter((s) => plain(s.name).includes(plain(query)));
  if (!found.length) {
    console.log(`Nic nenalezeno pro "${query}". Zkuste kratší část názvu nebo vypište všechny stanice.`);
    return;
  }

  for (const s of found) {
    console.log(`\n=== ${s.name} (${s.entrances.length} výstupů) ===`);
    const byVestibule = new Map<string, Entrance[]>();
    for (const e of s.entrances) {
      const key = e.vestibule || "(bez názvu vestibulu)";
      byVestibule.set(key, [...(byVestibule.get(key) ?? []), e]);
    }
    for (const [vestibule, list] of byVestibule) {
      console.log(`\n  Vestibul: ${vestibule}`);
      for (const e of list) {
        console.log(`    ${e.label || "–"}  ${e.description}  [linka ${e.lines}]  (${e.lat}, ${e.lon})`);
      }
    }
  }
}

main().catch((err) => {
  console.error("CHYBA:", err.message);
  process.exit(1);
});