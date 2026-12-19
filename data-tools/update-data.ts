/**
 * Aktualizace dat o vstupech do pražského metra.
 * Zdroj: IPR Praha, "Pražská integrovaná doprava – vstupy do metra" (GeoJSON).
 *
 * Spuštění (Node.js 18+), ve složce, kde leží tento soubor:
 *   npx tsx update-data.ts --inspect                  (stáhne z DEFAULT_SOURCE, jen vypíše strukturu)
 *   npx tsx update-data.ts                            (stáhne, převede, zkontroluje, uloží)
 *   npx tsx update-data.ts vstupy.geojson             (použije lokální soubor místo stažení)
 *   npx tsx update-data.ts vstupy.geojson --report    (navíc vypíše každou úpravu textu)
 *   npx tsx update-data.ts vstupy.geojson --osm-update (znovu stáhne polohy vstupů z OSM)
 *
 * Ruční opravy dat (překlepy apod.) jsou v souboru opravy.json vedle tohoto skriptu.
 *
 * Výsledek se uloží přímo do aplikace: ../app/assets/stanice.json (jediná kopie dat).
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// ---------- 1) NASTAVENÍ ----------
// Výchozí zdroj: přímá služba IPR Praha (ArcGIS FeatureServer, vrstva 0), souřadnice ve WGS84
const LAYER_URL = "https://mp.iprpraha.cz/arcgis/rest/services/Hosted/DOP_CUR_DOP_PID_VSTUPY_B/FeatureServer/0";
const DEFAULT_SOURCE = `${LAYER_URL}/query?outFields=*&where=1%3D1&outSR=4326&f=geojson`;
// Popis vrstvy (metadata), ze kterého se zjistí datum poslední úpravy dat
const META_SOURCE = process.env.METRO_META ?? `${LAYER_URL}?f=json`;

// Uvedení zdrojů a licencí. Údaje o výstupech jsou z IPR (CC BY 4.0, nutné uvést původ),
// polohy z OpenStreetMap (ODbL). Soubor stanice.json je proto odvozená databáze z dat OSM
// a zveřejňuje se pod licencí ODbL 1.0.
const ATTRIBUTION = {
  license: "ODbL 1.0",
  licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
  sources: [
    {
      name: "IPR Praha – Pražská integrovaná doprava – vstupy do metra",
      usedFor: "popisy, označení a ostatní údaje o výstupech",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      url: "https://lkod.cz/catalog/praha/datasets/https%3A%2F%2Fapi.lkod.cz%2Flod%2F03bdf7d6-a255-4e22-83f9-4b17b6822602%2Fcatalog%2F11068fe3-0a50-4df8-a703-0458a12478d0",
    },
    {
      name: "© přispěvatelé OpenStreetMap",
      usedFor: "polohy výstupů (kde jsou v OSM)",
      license: "ODbL 1.0",
      licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
      url: "https://www.openstreetmap.org/copyright",
    },
  ],
};
const SOURCE =
  process.argv.slice(2).find((a) => !a.startsWith("--")) ?? process.env.METRO_SOURCE ?? DEFAULT_SOURCE;
// Cesty se počítají od složky se skriptem, takže nezáleží na tom, odkud se skript spustí
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = join(HERE, "../app/assets/stanice.json"); // soubor, který načítá aplikace
const show = (file: string) => relative(process.cwd(), file) || file; // kratší cesta pro výpis
const MAX_LISTED = 15; // kolik změn nejvýše vypsat u každé skupiny
const FIXES_FILE = join(HERE, "opravy.json"); // tabulka ručních oprav

// Polohy výstupů z OpenStreetMap: uzly railway=subway_entrance s tagem ref:PID v Praze
const OSM_FILE = join(HERE, "osm-vstupy.json"); // uložená odpověď Overpass API
// Veřejné servery Overpass API: hlavní instance bývá přetížená, proto se při chybě zkusí další
const OVERPASS_URLS = process.env.METRO_OVERPASS
  ? [process.env.METRO_OVERPASS]
  : [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];
const OVERPASS_QUERY = `[out:json][timeout:90];
node["railway"="subway_entrance"]["ref:PID"](49.94,14.22,50.18,14.71);
out body;`;
const OSM_WARN_DISTANCE = 15; // metrů; větší odchylka polohy OSM od IPR se vypíše k ověření
// Overpass API odmítá (HTTP 406) dotazy bez popisné hlavičky User-Agent, proto se skript
// představí názvem projektu a odkazem, přes který lze autora kontaktovat
const OVERPASS_HEADERS = {
  "User-Agent": "Metror/1.0 (skolni projekt; https://github.com/JetLanzo/Metror-app)",
  Referer: "https://github.com/JetLanzo/Metror-app",
  Accept: "*/*",
};

// Výpis upozornění; počítají se jen hlavní řádky (ne odsazené podrobnosti), počet je v souhrnu
let warningCount = 0;
function warn(message: string): void {
  if (!message.startsWith(" ")) warningCount++;
  console.warn(message);
}

// Sloupce ve zdrojovém souboru (zjištěno z dodaného GeoJSON)
const F = {
  id: "objectid",
  code: "vst_kod", // kód výstupu (v OSM je součástí tagu ref:PID)
  stationId: "uzel_cislo",
  station: "uzel_nazev", // název stanice
  vestibule: "vest_nazev", // název vestibulu
  label: "vst_oznac", // označení výstupu (E1, E2 …)
  name: "vst_nazev", // název výstupu
  description: "vst_popis", // kam výstup vede (ulice, zastávky)
  lines: "vst_linka", // linky metra, které výstup obsluhuje
  elevator: "vst_vytah", // výtah (význam hodnot ověřit v metadatech)
  stairs: "vst_schod", // schody (hodnoty 0–3, použito jen pro určení typu)
  escalator: "vst_eskal", // eskalátory (hodnoty 0–3, použito jen pro určení typu)
  closedFrom: "vst_mim_od", // dočasné uzavření od
  closedTo: "vst_mim_do", // dočasné uzavření do
};

const PRAGUE = { minLon: 14.2, maxLon: 14.8, minLat: 49.9, maxLat: 50.2 };
const MIN_STATIONS = 55; // dodaná data obsahují 58 stanic
const MAX_SKIPPED_RATIO = 0.05;

// ---------- 2) TYPY ----------
type Entrance = {
  id: number | null;
  code: number | null; // kód výstupu (vst_kod)
  ref: string | null; // klíč pro párování s OpenStreetMap (tag ref:PID), např. U527S1E1
  label: string;
  exit: string; // jen číslo výstupu („E2“), prázdné, když výstup číslo nemá
  type: EntranceType; // street = východ na ulici, elevator = výtah, building = vstup do budovy
  name: string;
  description: string;
  vestibule: string;
  lines: string;
  elevator: number | null;
  closedFrom: string | null;
  closedTo: string | null;
  lat: number; // zobrazovaná poloha (z OSM, nebo z IPR – viz positionSource)
  lon: number;
  positionSource: PositionSource;
  iprLat: number; // původní poloha z IPR
  iprLon: number;
  osmDistance: number | null; // vzdálenost polohy OSM od IPR v metrech (null = v OSM nenalezeno)
};
type PositionSource = "osm" | "ipr";
type StationDraft = { id: number; name: string; entrances: Entrance[] }; // stanice během převodu
type Station = {
  id: number;
  name: string;
  lines: string[]; // linky metra ve stanici, např. ["A", "B"]
  center: { lat: number; lon: number }; // průměr poloh výstupů (pro vycentrování mapy)
  bounds: [number, number, number, number]; // obdélník se všemi výstupy: [západ, jih, východ, sever]
  entrances: Entrance[];
};
type EntranceType = "street" | "elevator" | "building";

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

// ---------- 4a) ČIŠTĚNÍ TEXTŮ ----------
// Automatické opravy formálních chyb (mezery, interpunkce). Opravy obsahu, např. překlepy
// v názvech ulic, sem nepatří – ty řeší ruční tabulka oprav podle objectid.
// Pravidla se použijí v tomto pořadí na každý textový údaj kromě linek.
type CleanRule = { name: string; pattern: RegExp; replace: string };
const CLEAN_RULES: CleanRule[] = [
  { name: "mezery na začátku nebo konci", pattern: /^\s+|\s+$/g, replace: "" },
  { name: "více mezer za sebou", pattern: /\s{2,}/g, replace: " " },
  { name: "zdvojené označení (E1 E1)", pattern: /^(E\d+) \1(?= |$)/, replace: "$1" },
  { name: "mezera před čárkou nebo tečkou", pattern: /(?<=\S) +(?=[,.])/g, replace: "" },
  // jen před písmenem, aby zůstalo např. „nástupiště 1,2,3“
  { name: "chybějící mezera za čárkou", pattern: /,(?=\p{L})/gu, replace: ", " },
  // jen před velkým písmenem: „I.P.Pavlova“ → „I. P. Pavlova“, „n. L.-St. B.“ zůstane
  { name: "chybějící mezera za tečkou", pattern: /\.(?=\p{Lu})/gu, replace: ". " },
];

type CleanChange = { id: unknown; field: string; before: string; after: string };
const cleanChanges: CleanChange[] = []; // seznam všech úprav (pro výpis --report)
const ruleCounts = new Map<string, number>(); // kolikrát se které pravidlo použilo

function clean(value: unknown, id: unknown, field: string): string {
  const before = String(value ?? "");
  let result = before;
  for (const rule of CLEAN_RULES) {
    const next = result.replace(rule.pattern, rule.replace);
    if (next !== result) {
      ruleCounts.set(rule.name, (ruleCounts.get(rule.name) ?? 0) + 1);
      result = next;
    }
  }
  if (result !== before) cleanChanges.push({ id, field, before, after: result });
  return result;
}

function printCleanSummary(detailed: boolean): void {
  const records = new Set(cleanChanges.map((c) => c.id)).size;
  console.log(`Čištění textů: ${cleanChanges.length} úprav v ${records} záznamech`);
  for (const rule of CLEAN_RULES) {
    const n = ruleCounts.get(rule.name);
    if (n) console.log(`  ${rule.name}: ${n}`);
  }
  if (detailed) {
    for (const c of cleanChanges) {
      console.log(`  [${c.id}] ${c.field}: "${c.before}" → "${c.after}"`);
    }
  } else if (cleanChanges.length) {
    console.log("  (podrobný seznam úprav vypíše přepínač --report)");
  }
}

// ---------- 4b) RUČNÍ OPRAVY ----------
// Opravy obsahu (překlepy, prohozené údaje) ze souboru opravy.json. Každá oprava nahradí
// v jednom poli jednoho záznamu (podle objectid) text „find“ textem „replace“.
// Prázdné „find“ znamená: pole je prázdné a vyplní se hodnotou „replace“.
// Když se oprava nepoužije, skript upozorní – IPR mohl chybu mezitím opravit sám.
const FIX_FIELDS = ["vestibule", "label", "name", "description", "type", "positionSource", "code"] as const;
type FixField = (typeof FIX_FIELDS)[number];
const TEXT_FIELDS: readonly FixField[] = ["vestibule", "label", "name", "description"];
const ENTRANCE_TYPES: readonly EntranceType[] = ["street", "elevator", "building"];
const POSITION_SOURCES: readonly PositionSource[] = ["osm", "ipr"];
type Fix = { id: number; field: FixField; find: string; replace: string; reason: string };

const usedFixes = new Set<Fix>();

async function loadFixes(): Promise<Map<number, Fix[]>> {
  let list: unknown;
  try {
    list = JSON.parse(await readFile(FIXES_FILE, "utf8")).opravy;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      warn(`Upozornění: soubor ${show(FIXES_FILE)} nenalezen, ruční opravy se neprovedou.`);
      return new Map();
    }
    throw new Error(`Soubor ${show(FIXES_FILE)} nejde přečíst: ${(err as Error).message}`);
  }
  if (!Array.isArray(list)) throw new Error(`V souboru ${show(FIXES_FILE)} chybí seznam "opravy".`);

  const byId = new Map<number, Fix[]>();
  list.forEach((fix: any, i: number) => {
    const ok =
      typeof fix?.id === "number" &&
      FIX_FIELDS.includes(fix.field) &&
      typeof fix.find === "string" &&
      typeof fix.replace === "string";
    if (!ok) {
      throw new Error(`Chybná oprava č. ${i + 1} v ${show(FIXES_FILE)}: ${JSON.stringify(fix)}`);
    }
    // u typu musí být find i replace jeden z povolených typů
    if (fix.field === "type" && !(ENTRANCE_TYPES.includes(fix.find) && ENTRANCE_TYPES.includes(fix.replace))) {
      throw new Error(`Chybná oprava č. ${i + 1}: typ musí být ${ENTRANCE_TYPES.join(", ")}`);
    }
    if (
      fix.field === "positionSource" &&
      !(POSITION_SOURCES.includes(fix.find) && POSITION_SOURCES.includes(fix.replace))
    ) {
      throw new Error(`Chybná oprava č. ${i + 1}: zdroj polohy musí být ${POSITION_SOURCES.join(", ")}`);
    }
    if (fix.field === "code" && !(/^\d+$/.test(fix.find) && /^\d+$/.test(fix.replace))) {
      throw new Error(`Chybná oprava č. ${i + 1}: kód výstupu musí být číslo`);
    }
    byId.set(fix.id, [...(byId.get(fix.id) ?? []), fix]);
  });
  return byId;
}

// fields: která pole se v tomto průchodu opravují (texty se opravují před určením typu,
// typ až po něm, aby se žádná oprava nepoužila dvakrát)
function applyFixes(e: Entrance, fixes: Fix[] | undefined, fields: readonly FixField[]): void {
  for (const fix of fixes ?? []) {
    if (!fields.includes(fix.field)) continue;
    if (fix.field === "code") {
      // oprava kódu výstupu změní i klíč pro párování s OSM (ref)
      if (String(e.code) !== fix.find) continue;
      e.code = Number(fix.replace);
      if (e.ref) e.ref = e.ref.replace(/E\d+$/, `E${e.code}`);
      usedFixes.add(fix);
      continue;
    }
    if (fix.field === "type" || fix.field === "positionSource") {
      if (e[fix.field] !== fix.find) continue;
      (e as unknown as Record<string, string>)[fix.field] = fix.replace;
      usedFixes.add(fix);
      continue;
    }
    const current = e[fix.field];
    if (fix.find === "") {
      if (current !== "") continue;
      e[fix.field] = fix.replace;
    } else {
      if (!current.includes(fix.find)) continue;
      e[fix.field] = current.replaceAll(fix.find, fix.replace);
    }
    usedFixes.add(fix);
  }
}

function printFixSummary(fixes: Map<number, Fix[]>, detailed: boolean): void {
  const all = [...fixes.values()].flat();
  if (!all.length) return;
  console.log(`Ruční opravy: použito ${usedFixes.size} z ${all.length}`);
  for (const fix of all) {
    const used = usedFixes.has(fix);
    if (!used) {
      warn(`  Upozornění: oprava nepoužita [${fix.id}] ${fix.field}: "${fix.find}" (záznam chybí nebo se text změnil)`);
    } else if (detailed) {
      console.log(`  [${fix.id}] ${fix.field}: "${fix.find}" → "${fix.replace}" (${fix.reason})`);
    }
  }
}

// ---------- 4c) ČÍSLO VÝSTUPU ----------
// Z označení vezme jen číslo výstupu: „E2“ → „E2“, „E2 (B)“ → „E2“.
// Písmeno v závorce určuje řadu číslování na přestupních stanicích (Můstek, Florenc);
// tutéž informaci nese název vestibulu, proto se do čísla výstupu nepřenáší.
// Označení bez čísla („(TRAM Červený Vrch)“, „(-)“) dají prázdné číslo.
const unexpectedLabels: string[] = []; // označení začínající na E, ale v neznámém tvaru

function exitNumber(label: string): string {
  const match = label.match(/^(E\d+)(?: \([ABC]\))?$/);
  if (match) return match[1];
  if (/^E\d/.test(label)) unexpectedLabels.push(label);
  return "";
}

// ---------- 4d) TYP ZÁZNAMU ----------
// Ne každý záznam je východ na ulici. Typ se určí podle pravidel v tomto pořadí:
//   building – vstup přímo do budovy (obchodní centrum, garáže, obchod): označení
//              „(Obchodní centrum)“, „(Lidl)“, „(P+R)“ nebo podlaží v popisu
//   elevator – samostatný výtah: bez schodů i eskalátorů, s výtahem,
//              nebo „výtah“ / „lift“ v označení či názvu
//   street   – vše ostatní (východ na ulici, k zastávce, na autobusové stání…)
// Výjimky z pravidel se zapisují do opravy.json (pole "type").
const BUILDING_LABELS = ["(Obchodní centrum)", "(Lidl)", "(P+R)"];

function entranceType(e: Entrance, stairs: number, escalators: number, elevators: number): EntranceType {
  if (BUILDING_LABELS.includes(e.label) || /podlaží\s*-?\d/i.test(e.description)) return "building";
  if ((!stairs && !escalators && elevators > 0) || /výtah|lift/i.test(`${e.label} ${e.name}`)) return "elevator";
  return "street";
}

// ---------- 4f) POLOHY Z OPENSTREETMAP ----------
// Podkladová mapa aplikace se kreslí z OSM, proto se výstupy zobrazují v poloze z OSM:
// sedí tak s nakreslenými budovami a ulicemi. Párování přes ref:PID (pole ref).
// Poloha z IPR zůstává v polích iprLat/iprLon. Když výstup v OSM chybí, nebo má jeho
// kód v IPR více záznamů či v OSM více uzlů, zůstává poloha z IPR. Odchylka nad
// OSM_WARN_DISTANCE se vypíše k ověření. Výjimky: opravy.json, pole "positionSource".
type OsmNode = { id: number; lat: number; lon: number; tags?: Record<string, string> };

const osmCandidates = new Map<Entrance, { lat: number; lon: number }>(); // nalezená poloha OSM
const positionReport = {
  missing: [] as string[], // výstup v OSM nenalezen
  ambiguous: [] as string[], // více uzlů OSM se stejným ref:PID
  sharedIpr: [] as string[], // stejný kód u více záznamů IPR
  far: [] as string[], // odchylka nad OSM_WARN_DISTANCE
  usedRefs: new Set<string>(), // ref:PID uzlů OSM, které se spárovaly
};
let osmInfo = ""; // stav dat OSM pro souhrn

async function downloadOsm(): Promise<any> {
  const errors: string[] = [];
  for (const url of OVERPASS_URLS) {
    try {
      return await downloadOsmFrom(url);
    } catch (err) {
      const message = `${new URL(url).host}: ${(err as Error).message}`;
      console.log(`  ${message}`);
      errors.push(message);
    }
  }
  throw new Error(errors.length > 1 ? "žádný server neodpověděl" : errors[0]);
}

async function downloadOsmFrom(url: string): Promise<any> {
  console.log(`OSM: stahuji vstupy z Overpass API (${new URL(url).host})…`);
  const res = await fetch(url, {
    method: "POST",
    headers: OVERPASS_HEADERS,
    body: new URLSearchParams({ data: OVERPASS_QUERY }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const hint = [429, 502, 503, 504].includes(res.status) ? ", server je přetížený nebo nedostupný" : "";
    throw new Error(`HTTP ${res.status}${hint}`);
  }
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    // místo JSON přišla stránka (Overpass tak vrací chybová hlášení) – vypíše se její text
    throw new Error(`server nevrátil data, ale hlášení: ${overpassMessage(text)}`);
  }
  if (!Array.isArray(data?.elements) || !data.elements.length) {
    throw new Error(data?.remark ?? "odpověď neobsahuje žádné vstupy");
  }
  data.downloadedAt = new Date().toISOString();
  await writeFile(OSM_FILE, JSON.stringify(data, null, 2));
  console.log(`OSM: uloženo ${data.elements.length} vstupů do ${show(OSM_FILE)}`);
  return data;
}

// Z chybové stránky Overpass vytáhne čitelný text (bez značek HTML/XML), nejvýše 300 znaků
function overpassMessage(page: string): string {
  const remark = page.match(/<remark>([\s\S]*?)<\/remark>/i)?.[1];
  const error = page.match(/<strong[^>]*>\s*Error\s*<\/strong>\s*:?([\s\S]*?)<\/p>/i)?.[1];
  const body = page.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1];
  const raw = remark ?? error ?? body ?? page;
  const plain = raw.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return plain.replace(/\s+/g, " ").trim().slice(0, 300) || "(prázdná odpověď)";
}

async function readOsmFile(): Promise<any> {
  try {
    return JSON.parse(await readFile(OSM_FILE, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`Soubor ${show(OSM_FILE)} nejde přečíst: ${(err as Error).message}`);
  }
}

// Vrátí uzly OSM podle ref:PID. Uložený soubor se použije, dokud se nespustí --osm-update
// (nebo dokud soubor neexistuje); když stažení selže, použije se uložený soubor.
async function loadOsm(): Promise<Map<string, OsmNode[]> | null> {
  let data = process.argv.includes("--osm-update") ? null : await readOsmFile();
  if (data) {
    console.log(`OSM: použit uložený soubor ${show(OSM_FILE)} (pro nové stažení přidejte --osm-update)`);
  } else {
    try {
      data = await downloadOsm();
    } catch (err) {
      warn(`Upozornění: vstupy z OSM se nepodařilo stáhnout (${(err as Error).message}).`);
      data = await readOsmFile();
      if (!data) {
        warn("  Polohy zůstanou z IPR.");
        return null;
      }
      warn(`  Použit dříve uložený soubor ${show(OSM_FILE)}.`);
    }
  }
  const stamp = String(data.osm3s?.timestamp_osm_base ?? data.downloadedAt ?? "").slice(0, 10);
  osmInfo = `${data.elements.length} uzlů${stamp ? `, stav k ${stamp}` : ""}`;

  const byRef = new Map<string, OsmNode[]>();
  for (const el of data.elements) {
    if (el?.type !== "node" || typeof el.lat !== "number" || typeof el.lon !== "number") continue;
    const refs = String(el.tags?.["ref:PID"] ?? "").split(";").map((r: string) => r.trim()).filter(Boolean);
    for (const ref of refs) byRef.set(ref, [...(byRef.get(ref) ?? []), el]);
  }
  return byRef;
}

// Najde k výstupu uzel OSM a nastaví zdroj polohy (souřadnice se přepíšou až ve finishPosition)
function matchOsm(e: Entrance, stationName: string, osm: Map<string, OsmNode[]> | null, iprRefCount: Map<string, number>): void {
  if (!osm || !e.ref) return;
  const who = `${stationName}, ${e.exit || e.label || "bez označení"} (id ${e.id})`;
  const nodes = osm.get(e.ref) ?? [];
  if ((iprRefCount.get(e.ref) ?? 0) > 1) {
    positionReport.sharedIpr.push(who);
    positionReport.usedRefs.add(e.ref);
    return;
  }
  if (!nodes.length) {
    positionReport.missing.push(`${who} – ${e.ref}`);
    return;
  }
  positionReport.usedRefs.add(e.ref);
  if (nodes.length > 1) {
    positionReport.ambiguous.push(`${who} – ${e.ref} (${nodes.length} uzly)`);
    return;
  }
  const node = { lat: Number(nodes[0].lat.toFixed(6)), lon: Number(nodes[0].lon.toFixed(6)) };
  osmCandidates.set(e, node);
  e.osmDistance = Number(distance(e, node).toFixed(1));
  e.positionSource = "osm";
}

// Podle zdroje polohy (po případné ruční opravě) nastaví zobrazované souřadnice
function finishPosition(e: Entrance, stationName: string): void {
  const node = osmCandidates.get(e);
  if (e.positionSource === "osm" && !node) {
    warn(`Upozornění: ${stationName} (id ${e.id}): poloha z OSM nejde použít, výstup v OSM chybí.`);
    e.positionSource = "ipr";
  }
  if (e.positionSource === "osm" && node) {
    e.lat = node.lat;
    e.lon = node.lon;
    if ((e.osmDistance ?? 0) > OSM_WARN_DISTANCE) {
      positionReport.far.push(`${stationName}, ${e.exit || e.label || "bez označení"} (id ${e.id}): ${e.osmDistance} m`);
    }
  }
}

function printPositionSummary(osm: Map<string, OsmNode[]> | null, stations: Station[]): void {
  if (!osm) return;
  const all = stations.flatMap((s) => s.entrances);
  const fromOsm = all.filter((e) => e.positionSource === "osm").length;
  console.log(`Polohy výstupů: z OSM ${fromOsm}, z IPR ${all.length - fromOsm} (OSM: ${osmInfo})`);
  printList("bez protějšku v OSM", positionReport.missing);
  printList("více uzlů OSM se stejným ref:PID (poloha z IPR)", positionReport.ambiguous);
  printList("stejný kód u více záznamů IPR (poloha z IPR)", positionReport.sharedIpr);
  const osmOnly = [...osm.keys()].filter((ref) => !positionReport.usedRefs.has(ref)).sort();
  printList("uzly OSM bez protějšku v IPR", osmOnly);
  if (positionReport.far.length) {
    warn(`Upozornění: poloha z OSM se od IPR liší o více než ${OSM_WARN_DISTANCE} m (${positionReport.far.length}), ověřit na místě:`);
    positionReport.far.forEach((f) => warn(`  ${f}`));
  }
}

// ---------- 4) PŘEVOD NA STRUKTURU PRO APLIKACI ----------
const text = (v: unknown) => String(v ?? "").trim();
const orNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

function transform(geo: any, fixes: Map<number, Fix[]>, osm: Map<string, OsmNode[]> | null): Station[] {
  const features: any[] = geo.features ?? [];
  const byStation = new Map<number, StationDraft>();
  let skipped = 0;

  for (const f of features) {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const stationId = Number(p[F.stationId]);
    const stationName = clean(p[F.station], p[F.id], "stanice");
    if (!stationName || Number.isNaN(stationId) || typeof lon !== "number" || typeof lat !== "number") {
      skipped++;
      continue;
    }
    const station = byStation.get(stationId) ?? { id: stationId, name: stationName, entrances: [] };
    const entrance: Entrance = {
      id: p[F.id] ?? null,
      code: p[F.code] ?? null,
      ref: p[F.code] !== null && p[F.code] !== undefined ? `U${stationId}S1E${p[F.code]}` : null,
      label: clean(p[F.label], p[F.id], "označení"),
      exit: "", // doplní se níže z označení, až po ručních opravách
      type: "street", // doplní se níže podle pravidel
      name: clean(p[F.name], p[F.id], "název"),
      description: clean(p[F.description], p[F.id], "popis"),
      vestibule: clean(p[F.vestibule], p[F.id], "vestibul"),
      lines: text(p[F.lines]),
      elevator: p[F.elevator] ?? null,
      closedFrom: orNull(p[F.closedFrom]),
      closedTo: orNull(p[F.closedTo]),
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      positionSource: "ipr",
      iprLat: Number(lat.toFixed(6)),
      iprLon: Number(lon.toFixed(6)),
      osmDistance: null,
    };
    applyFixes(entrance, fixes.get(Number(entrance.id)), TEXT_FIELDS);
    applyFixes(entrance, fixes.get(Number(entrance.id)), ["code"]);
    entrance.exit = exitNumber(entrance.label);
    entrance.type = entranceType(
      entrance,
      Number(p[F.stairs] ?? 0),
      Number(p[F.escalator] ?? 0),
      Number(p[F.elevator] ?? 0),
    );
    applyFixes(entrance, fixes.get(Number(entrance.id)), ["type"]);
    station.entrances.push(entrance);
    byStation.set(stationId, station);
  }

  // Polohy z OSM až po všech opravách (oprava kódu mění ref). Kód, který má v IPR víc
  // záznamů, nejde jednoznačně spárovat.
  const refCount = new Map<string, number>();
  for (const s of byStation.values()) {
    for (const e of s.entrances) if (e.ref) refCount.set(e.ref, (refCount.get(e.ref) ?? 0) + 1);
  }
  for (const s of byStation.values()) {
    for (const e of s.entrances) {
      matchOsm(e, s.name, osm, refCount);
      applyFixes(e, fixes.get(Number(e.id)), ["positionSource"]);
      finishPosition(e, s.name);
    }
  }

  if (features.length && skipped / features.length > MAX_SKIPPED_RATIO) {
    throw new Error(`Příliš mnoho nepoužitelných záznamů: ${skipped}/${features.length}`);
  }
  if (skipped) warn(`Přeskočeno záznamů: ${skipped}`);

  return [...byStation.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "cs"))
    .map((s) => ({
      id: s.id,
      name: s.name,
      ...stationGeometry(s),
      entrances: s.entrances.sort(
        (x, y) =>
          x.vestibule.localeCompare(y.vestibule, "cs") ||
          x.label.localeCompare(y.label, "cs", { numeric: true }) ||
          x.lat - y.lat,
      ),
    }));
}

// Linky, střed a hranice stanice spočtené z jejích výstupů
function stationGeometry(s: StationDraft): Pick<Station, "lines" | "center" | "bounds"> {
  const lines = [...new Set(s.entrances.flatMap((e) => e.lines.split(",").map((l) => l.trim())))]
    .filter(Boolean)
    .sort();
  const lats = s.entrances.map((e) => e.lat);
  const lons = s.entrances.map((e) => e.lon);
  const avg = (values: number[]) => Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(6));
  return {
    lines,
    center: { lat: avg(lats), lon: avg(lons) },
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
  };
}

// ---------- 4e) DUPLICITY ----------
// Záznamy se stejným popisem nebo označením nejsou v datech IPR duplicity: jde o různá
// místa téhož výstupu (schody, eskalátor, výtah, rampa, druhá strana ulice), která mají
// kód výstupu ve tvaru X a X1 (např. Můstek E8: kódy 108 a 1081) a leží 5–60 m od sebe.
// Proto se nic neslučuje. Skript jen upozorní na skutečnou duplicitu: dva záznamy téže
// stanice se shodným označením, názvem, popisem i typem blíž než DUPLICATE_DISTANCE.
const DUPLICATE_DISTANCE = 5; // metrů

// přibližná vzdálenost v metrech (na území Prahy dostatečně přesná)
function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dx = (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  const dy = (a.lat - b.lat) * 110540;
  return Math.hypot(dx, dy);
}

function findDuplicates(stations: Station[]): string[] {
  const found: string[] = [];
  for (const s of stations) {
    s.entrances.forEach((a, i) => {
      for (const b of s.entrances.slice(i + 1)) {
        const same =
          a.label === b.label && a.name === b.name && a.description === b.description && a.type === b.type;
        const d = distance(a, b);
        if (same && d < DUPLICATE_DISTANCE) {
          found.push(`${s.name}: ${a.label || "bez označení"} (id ${a.id} a ${b.id}, ${d.toFixed(1)} m)`);
        }
      }
    });
  }
  return found;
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
  if (noLabel) warn(`Upozornění: výstupů bez označení: ${noLabel}`);
  const all = stations.flatMap((s) => s.entrances);
  const numbered = all.filter((e) => e.exit).length;
  console.log(`Výstupy s číslem: ${numbered}, bez čísla: ${all.length - numbered}`);
  const byType = ENTRANCE_TYPES.map((t) => `${t} ${all.filter((e) => e.type === t).length}`);
  console.log(`Typy záznamů: ${byType.join(", ")}`);
  const duplicates = findDuplicates(stations);
  if (duplicates.length) {
    warn(`Upozornění: pravděpodobné duplicity (${duplicates.length}):`);
    duplicates.forEach((d) => warn(`  ${d}`));
  } else {
    console.log(`Duplicity: žádné (shodné záznamy blíž než ${DUPLICATE_DISTANCE} m)`);
  }
  if (unexpectedLabels.length) {
    warn(`Upozornění: označení v neznámém tvaru (číslo výstupu nezjištěno): ${unexpectedLabels.join(", ")}`);
  }
  console.log(`Výstupů s vyplněným dočasným uzavřením: ${closed}`);
  const all2 = stations.flatMap((s) => s.entrances);
  const noCode = all2.filter((e) => e.code === null).length;
  if (noCode) warn(`Upozornění: výstupů bez kódu (vst_kod): ${noCode}`);
  const refCount = new Map<string, number>();
  for (const e of all2) if (e.ref) refCount.set(e.ref, (refCount.get(e.ref) ?? 0) + 1);
  const sharedRefs = [...refCount].filter(([, n]) => n > 1).map(([ref]) => ref);
  if (sharedRefs.length) {
    warn(`Upozornění: stejný kód výstupu u více záznamů (párování s OSM nebude jednoznačné): ${sharedRefs.join(", ")}`);
  }
}

// ---------- 6) POROVNÁNÍ S PŘEDCHOZÍ VERZÍ ----------
// Porovnává se celý obsah každého výstupu (všechna pole), takže se pozná i oprava
// textu nebo označení, nejen přidaný či odebraný výstup. Výstupy se párují podle objectid.
type Diff = { added: string[]; removed: string[]; changed: string[] };

function entranceMap(stations: Station[]): Map<string, { label: string; json: string }> {
  const map = new Map<string, { label: string; json: string }>();
  for (const s of stations) {
    for (const e of s.entrances) {
      const key = e.id !== null ? String(e.id) : `${s.id}:${e.lat},${e.lon}`;
      map.set(key, {
        label: `${s.name}, ${e.label || "bez označení"} (id ${e.id ?? "?"})`,
        json: JSON.stringify({ station: s.name, ...e }),
      });
    }
  }
  return map;
}

function compare(before: Station[], after: Station[]): Diff {
  const old = entranceMap(before);
  const now = entranceMap(after);
  const diff: Diff = { added: [], removed: [], changed: [] };
  for (const [key, e] of now) {
    const prev = old.get(key);
    if (!prev) diff.added.push(e.label);
    else if (prev.json !== e.json) diff.changed.push(e.label);
  }
  for (const [key, e] of old) if (!now.has(key)) diff.removed.push(e.label);
  return diff;
}

function printList(title: string, items: string[]): void {
  if (!items.length) return;
  console.log(`  ${title}: ${items.length}`);
  items.slice(0, MAX_LISTED).forEach((i) => console.log(`    ${i}`));
  if (items.length > MAX_LISTED) console.log(`    … a dalších ${items.length - MAX_LISTED}`);
}

type PreviousFile = { stations: Station[]; dataUpdatedAt: string | null; attribution: unknown };

async function loadPrevious(): Promise<PreviousFile> {
  try {
    const file = JSON.parse(await readFile(OUT_FILE, "utf8"));
    return { stations: file.stations ?? [], dataUpdatedAt: file.dataUpdatedAt ?? null, attribution: file.attribution };
  } catch {
    return { stations: [], dataUpdatedAt: null, attribution: undefined };
  }
}

// Datum poslední úpravy dat z popisu vrstvy IPR (editingInfo). Přednost má dataLastEditDate
// (jen změny dat), když chybí, použije se lastEditDate (může zahrnovat i změnu struktury tabulky).
async function loadDataDate(): Promise<string | null> {
  try {
    const res = await fetch(META_SOURCE);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const meta = await res.json();
    if (meta?.error) throw new Error(meta.error.message ?? "služba vrátila chybu");
    const ms = meta?.editingInfo?.dataLastEditDate ?? meta?.editingInfo?.lastEditDate;
    if (typeof ms !== "number") throw new Error("datum v odpovědi chybí");
    return new Date(ms).toISOString();
  } catch (err) {
    warn(`Upozornění: datum poslední úpravy dat se nepodařilo zjistit (${(err as Error).message}).`);
    return null;
  }
}

// ---------- 7) HLAVNÍ PRŮBĚH ----------
async function main() {
  // aby bylo z výpisu hned jasné, odkud data pocházejí
  const fromServer = /^https?:\/\//.test(SOURCE);
  console.log(fromServer ? `Zdroj dat: server IPR (${SOURCE.split("?")[0]})` : `Zdroj dat: lokální soubor ${SOURCE}`);
  const geo = await load();
  if (fromServer) console.log(`Staženo záznamů: ${geo.features?.length ?? 0}`);

  if (process.argv.includes("--inspect")) {
    console.log("Počet objektů:", geo.features?.length);
    console.log("Sloupce:", Object.keys(geo.features?.[0]?.properties ?? {}));
    console.log("Ukázka:", JSON.stringify(geo.features?.[0], null, 2));
    return;
  }

  const fixes = await loadFixes();
  const osm = await loadOsm();
  const stations = transform(geo, fixes, osm);
  printCleanSummary(process.argv.includes("--report"));
  printFixSummary(fixes, process.argv.includes("--report"));
  printPositionSummary(osm, stations);
  validate(stations);

  const previousFile = await loadPrevious();
  const previous = previousFile.stations;

  let dataUpdatedAt = await loadDataDate();
  if (!dataUpdatedAt && previousFile.dataUpdatedAt) {
    warn("  Ponechávám datum z předchozí verze souboru.");
    dataUpdatedAt = previousFile.dataUpdatedAt;
  }
  if (dataUpdatedAt) {
    console.log(`Poslední úprava dat IPR: ${dataUpdatedAt.slice(0, 10)}`);
    if (!/^https?:\/\//.test(SOURCE)) {
      console.log("  (datum platí pro vrstvu na serveru IPR, lokální soubor může být starší)");
    }
  }

  // Celkové porovnání zachytí i změny, které se netýkají jednotlivých výstupů
  // (např. nové pole u stanice nebo jiné pořadí)
  const unchanged =
    JSON.stringify(previous) === JSON.stringify(stations) &&
    previousFile.dataUpdatedAt === dataUpdatedAt &&
    JSON.stringify(previousFile.attribution) === JSON.stringify(ATTRIBUTION);
  if (unchanged) {
    console.log(`Data se nezměnila, ${show(OUT_FILE)} zůstává beze změny.`);
    printSummary(stations, fixes, dataUpdatedAt, "beze změny");
  } else {
    // generatedAt = kdy běžel skript, dataUpdatedAt = kdy IPR naposledy upravilo data
    const output = { generatedAt: new Date().toISOString(), dataUpdatedAt, source: SOURCE, attribution: ATTRIBUTION, stations };
    const content = JSON.stringify(output, null, 2);
    await mkdir(dirname(OUT_FILE), { recursive: true });
    await writeFile(OUT_FILE, content);

    const total = stations.reduce((n, s) => n + s.entrances.length, 0);
    console.log(`Uloženo do ${show(OUT_FILE)}: ${stations.length} stanic, ${total} výstupů.`);
    if (!previous.length) {
      console.log("  (první uložení, předchozí verze neexistovala)");
    } else {
      const diff = compare(previous, stations);
      printList("přidáno", diff.added);
      printList("odebráno", diff.removed);
      printList("změněno", diff.changed);
      if (!diff.added.length && !diff.removed.length && !diff.changed.length) {
        console.log("  Výstupy jsou stejné, změnila se jen metadata, struktura nebo pořadí.");
      }
    }
    printSummary(stations, fixes, dataUpdatedAt, `uloženo do ${show(OUT_FILE)}`);
  }
}

// ---------- 8) SOUHRN ----------
// Přehled celého běhu na jednom místě (pro kontrolu i jako podklad do dokumentace)
function printSummary(
  stations: Station[],
  fixes: Map<number, Fix[]>,
  dataUpdatedAt: string | null,
  result: string,
): void {
  const all = stations.flatMap((s) => s.entrances);
  const perLine = ["A", "B", "C"].map((l) => `${l} ${stations.filter((s) => s.lines.includes(l)).length}`);
  const byType = ENTRANCE_TYPES.map((t) => `${t} ${all.filter((e) => e.type === t).length}`);
  const fixCount = [...fixes.values()].flat().length;
  const fromServer = /^https?:\/\//.test(SOURCE);

  console.log("\n========== SOUHRN ==========");
  console.log(`Zdroj:             ${fromServer ? "server IPR" : `lokální soubor ${SOURCE}`}`);
  console.log(`Úprava dat IPR:    ${dataUpdatedAt ? dataUpdatedAt.slice(0, 10) : "nezjištěno"}`);
  console.log(`Stanice:           ${stations.length} (linka ${perLine.join(", ")})`);
  console.log(`Záznamy:           ${all.length} (${byType.join(", ")})`);
  console.log(`Číslo výstupu:     ${all.filter((e) => e.exit).length} s číslem, ${all.filter((e) => !e.exit).length} bez čísla`);
  console.log(`Čištění textů:     ${cleanChanges.length} úprav`);
  console.log(`Ruční opravy:      ${usedFixes.size} z ${fixCount} použito`);
  const fromOsm = all.filter((e) => e.positionSource === "osm").length;
  console.log(`Polohy:            ${fromOsm} z OSM, ${all.length - fromOsm} z IPR (nad ${OSM_WARN_DISTANCE} m: ${positionReport.far.length})`);
  console.log(`Duplicity:         ${findDuplicates(stations).length}`);
  console.log(`Upozornění:        ${warningCount}`);
  console.log(`Výsledek:          ${result}`);
}

main().catch((err) => {
  console.error("CHYBA:", err.message);
  process.exit(1);
});