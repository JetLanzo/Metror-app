/**
 * Data o stanicích a výstupech pro aplikaci.
 * Soubor assets/stanice.json vytváří skript data-tools/update-data.ts,
 * popis všech polí je v data-tools/README.md.
 */
import raw from "../assets/stanice.json";

export type EntranceType = "street" | "elevator" | "building";

export type Entrance = {
  id: number | null;
  code: number | null;
  ref: string | null;
  label: string;
  exit: string; // číslo výstupu („E2“), prázdné, když výstup číslo nemá
  type: EntranceType;
  name: string;
  description: string;
  vestibule: string;
  lines: string;
  lat: number; // zobrazovaná poloha (z OSM, nebo z IPR – viz positionSource)
  lon: number;
  positionSource: "osm" | "ipr";
  iprLat: number;
  iprLon: number;
  osmDistance: number | null;
};

export type Station = {
  id: number;
  name: string;
  lines: string[];
  center: { lat: number; lon: number };
  bounds: [west: number, south: number, east: number, north: number];
  entrances: Entrance[];
};

// TypeScript odvozuje typy z JSON obecně (např. type jako string), proto přetypování
export const stations = raw.stations as unknown as Station[];
export const dataUpdatedAt: string | null = raw.dataUpdatedAt ?? null;

// barvy linek pražského metra
export const LINE_COLORS: Record<string, string> = { A: "#1A9F55", B: "#F2B705", C: "#D7263D" };

// barvy a názvy typů záznamů pro mapu a seznam výstupů
export const TYPE_COLORS: Record<EntranceType, string> = {
  street: "#e63946",
  elevator: "#1d4ed8",
  building: "#6b7280",
};
export const TYPE_NAMES: Record<EntranceType, string> = {
  street: "východ",
  elevator: "výtah",
  building: "vstup do budovy",
};

// "Můstek" -> "mustek", aby šlo hledat bez diakritiky a velikosti písmen
export const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// "2026-07-14T07:49:00.000Z" -> "14. 7. 2026"
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;
}

// české skloňování: 1 výstup, 2–4 výstupy, 5 a více výstupů
export function exitsLabel(n: number): string {
  if (n === 1) return "1 výstup";
  if (n >= 2 && n <= 4) return `${n} výstupy`;
  return `${n} výstupů`;
}
