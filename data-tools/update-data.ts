/**
 * Aktualizace dat o vstupech do pražského metra.
 * Zdroj: IPR Praha, "Pražská integrovaná doprava – vstupy do metra" (GeoJSON).
 *
 * Spuštění (Node.js 18+), ve složce, kde leží tento soubor:
 *   npx tsx update-data.ts --inspect                  (stáhne z DEFAULT_SOURCE, jen vypíše strukturu)
 *   npx tsx update-data.ts                            (stáhne, převede, zkontroluje, uloží)
 *   npx tsx update-data.ts vstupy.geojson             (použije lokální soubor místo stažení)
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

// ---------- 1) NASTAVENÍ ----------
// Výchozí zdroj: přímá služba IPR Praha (ArcGIS FeatureServer, vrstva 0), souřadnice ve WGS84
const DEFAULT_SOURCE =
  "https://mp.iprpraha.cz/arcgis/rest/services/Hosted/DOP_CUR_DOP_PID_VSTUPY_B/FeatureServer/0/query?outFields=*&where=1%3D1&outSR=4326&f=geojson";
const SOURCE =
  process.argv.slice(2).find((a) => !a.startsWith("--")) ?? process.env.METRO_SOURCE ?? DEFAULT_SOURCE;
const OUT_FILE = "src/data/stanice.json";

// Sloupce ve zdrojovém souboru (zjištěno z dodaného GeoJSON)
const F = {
  id: "objectid",
  stationId: "uzel_cislo",
  station: "uzel_nazev", // název stanice
  vestibule: "vest_nazev", // název vestibulu
  label: "vst_oznac", // označení výstupu (E1, E2 …)
  name: "vst_nazev", // název výstupu
  description: "vst_popis", // kam výstup vede (ulice, zastávky)
  lines: "vst_linka", // linky metra, které výstup obsluhuje
  elevator: "vst_vytah", // výtah (význam hodnot ověřit v metadatech)
  closedFrom: "vst_mim_od", // dočasné uzavření od
  closedTo: "vst_mim_do", // dočasné uzavření do
};

const PRAGUE = { minLon: 14.2, maxLon: 14.8, minLat: 49.9, maxLat: 50.2 };
const MIN_STATIONS = 55; // dodaná data obsahují 58 stanic
const MAX_SKIPPED_RATIO = 0.05;

// ---------- 2) TYPY ----------
type Entrance = {
  id: number | null;
  label: string;
  name: string;
  description: string;
  vestibule: string;
  lines: string;
  elevator: number | null;
  closedFrom: string | null;
  closedTo: string | null;
  lat: number;
  lon: number;
};
type Station = { id: number; name: string; entrances: Entrance[] };

// ---------- 3) NAČTENÍ ----------
async function load(): Promise<any> {
  if (!SOURCE) throw new Error("Uveďte soubor nebo URL, např.: npx tsx update-data.ts vstupy.geojson --inspect");
  if (/^https?:\/\//.test(SOURCE)) {
    const res = await fetch(SOURCE);
    if (!res.ok) throw new Error(`Stažení selhalo: HTTP ${res.status}`);
    return checkResponse(await res.json());
  }
  return checkResponse(JSON.parse(await readFile(SOURCE, "utf8")));
}

// ArcGIS vrací chyby jako JSON s HTTP 200, a při překročení limitu záznamů vrátí jen část dat
function checkResponse(geo: any): any {
  if (geo?.error) {
    throw new Error(`Služba vrátila chybu: ${geo.error.message ?? JSON.stringify(geo.error)}`);
  }
  if (geo?.type !== "FeatureCollection") {
    throw new Error("Odpověď není GeoJSON (chybí FeatureCollection).");
  }
  if (geo.properties?.exceededTransferLimit) {
    throw new Error("Služba vrátila jen část záznamů (překročen maxRecordCount) – nutné stahovat po částech.");
  }
  return geo;
}

// ---------- 4) PŘEVOD NA STRUKTURU PRO APLIKACI ----------
const text = (v: unknown) => String(v ?? "").trim();
const orNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

function transform(geo: any): Station[] {
  const features: any[] = geo.features ?? [];
  const byStation = new Map<number, Station>();
  let skipped = 0;

  for (const f of features) {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const stationId = Number(p[F.stationId]);
    const stationName = text(p[F.station]);
    if (!stationName || Number.isNaN(stationId) || typeof lon !== "number" || typeof lat !== "number") {
      skipped++;
      continue;
    }
    const station = byStation.get(stationId) ?? { id: stationId, name: stationName, entrances: [] };
    station.entrances.push({
      id: p[F.id] ?? null,
      label: text(p[F.label]),
      name: text(p[F.name]),
      description: text(p[F.description]),
      vestibule: text(p[F.vestibule]),
      lines: text(p[F.lines]),
      elevator: p[F.elevator] ?? null,
      closedFrom: orNull(p[F.closedFrom]),
      closedTo: orNull(p[F.closedTo]),
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
    });
    byStation.set(stationId, station);
  }

  if (features.length && skipped / features.length > MAX_SKIPPED_RATIO) {
    throw new Error(`Příliš mnoho nepoužitelných záznamů: ${skipped}/${features.length}`);
  }
  if (skipped) console.warn(`Přeskočeno záznamů: ${skipped}`);

  return [...byStation.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "cs"))
    .map((s) => ({
      ...s,
      entrances: s.entrances.sort(
        (x, y) =>
          x.vestibule.localeCompare(y.vestibule, "cs") ||
          x.label.localeCompare(y.label, "cs", { numeric: true }) ||
          x.lat - y.lat,
      ),
    }));
}

// ---------- 5) KONTROLA ----------
function validate(stations: Station[]): void {
  if (stations.length < MIN_STATIONS) {
    throw new Error(`Podezřele málo stanic: ${stations.length} (očekáváno ≥ ${MIN_STATIONS})`);
  }
  let noLabel = 0;
  let closed = 0;
  for (const s of stations) {
    for (const e of s.entrances) {
      const ok =
        e.lon >= PRAGUE.minLon && e.lon <= PRAGUE.maxLon &&
        e.lat >= PRAGUE.minLat && e.lat <= PRAGUE.maxLat;
      if (!ok) throw new Error(`Souřadnice mimo Prahu: ${s.name} (${e.lat}, ${e.lon})`);
      if (!e.label) noLabel++;
      if (e.closedFrom || e.closedTo) closed++;
    }
  }
  // upozornění, ne chyby
  if (noLabel) console.warn(`Upozornění: výstupů bez označení: ${noLabel}`);
  console.log(`Výstupů s vyplněným dočasným uzavřením: ${closed}`);
}

// ---------- 6) POROVNÁNÍ S PŘEDCHOZÍ VERZÍ ----------
const keys = (st: Station[]) =>
  new Set(
    st.flatMap((s) =>
      s.entrances.map((e) => `${s.name} | ${e.description} | ${e.lat.toFixed(5)},${e.lon.toFixed(5)}`),
    ),
  );

async function loadPrevious(): Promise<Station[]> {
  try {
    return JSON.parse(await readFile(OUT_FILE, "utf8")).stations ?? [];
  } catch {
    return [];
  }
}

// ---------- 7) HLAVNÍ PRŮBĚH ----------
async function main() {
  const geo = await load();

  if (process.argv.includes("--inspect")) {
    console.log("Počet objektů:", geo.features?.length);
    console.log("Sloupce:", Object.keys(geo.features?.[0]?.properties ?? {}));
    console.log("Ukázka:", JSON.stringify(geo.features?.[0], null, 2));
    return;
  }

  const stations = transform(geo);
  validate(stations);

  const before = keys(await loadPrevious());
  const after = keys(stations);
  const added = [...after].filter((k) => !before.has(k));
  const removed = [...before].filter((k) => !after.has(k));

  if (!added.length && !removed.length) {
    console.log("Data se nezměnila, nic se neukládá.");
    return;
  }

  await mkdir(dirname(OUT_FILE), { recursive: true });
  await writeFile(
    OUT_FILE,
    JSON.stringify({ updatedAt: new Date().toISOString(), source: SOURCE, stations }, null, 2),
  );

  const total = stations.reduce((n, s) => n + s.entrances.length, 0);
  console.log(`Uloženo: ${stations.length} stanic, ${total} výstupů.`);
  if (before.size) {
    added.forEach((k) => console.log("  + přidáno:", k));
    removed.forEach((k) => console.log("  - odebráno:", k));
  }
}

main().catch((err) => {
  console.error("CHYBA:", err.message);
  process.exit(1);
});