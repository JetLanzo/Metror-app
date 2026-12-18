/**
 * Test MapLibre (krok 3, výstup 1): mapa Prahy + výstupy vybrané stanice ze stanice.json.
 *
 * Soubor assets/stanice.json vytváří a sem kopíruje skript data-tools/update-data.ts
 * (stačí ve složce data-tools spustit: npm run update-data).
 *
 * Kód vychází z dokumentace MapLibre React Native v11 (Map, Camera, GeoJSONSource, Layer).
 * Nebyl sestaven ani spuštěn, takže při chybě porovnejte s dokumentací:
 * https://maplibre.org/maplibre-react-native/docs/components/map
 */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Camera, GeoJSONSource, Layer, Map } from "@maplibre/maplibre-react-native";
import data from "./assets/stanice.json";

// Testovací stanice, jejíž výstupy se zobrazí
const STATION = "Můstek";

// Styl mapy: pro test OpenFreeMap (bez API klíče). Při problémech vyzkoušejte
// ukázkový styl MapLibre: "https://demotiles.maplibre.org/style.json"
const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

const station = data.stations.find((s) => s.name === STATION);
const entrances = station?.entrances ?? [];

// Výstupy jako GeoJSON (pořadí souřadnic je [délka, šířka])
const points = {
  type: "FeatureCollection" as const,
  features: entrances.map((e) => ({
    type: "Feature" as const,
    properties: { label: e.label, description: e.description },
    geometry: { type: "Point" as const, coordinates: [e.lon, e.lat] },
  })),
};

// Střed mapy: průměr souřadnic výstupů (když stanice chybí, střed Prahy)
const center: [number, number] = entrances.length
  ? [
      entrances.reduce((sum, e) => sum + e.lon, 0) / entrances.length,
      entrances.reduce((sum, e) => sum + e.lat, 0) / entrances.length,
    ]
  : [14.4378, 50.0755];

export default function App() {
  const [status, setStatus] = useState("Načítám mapu…");

  return (
    <View style={styles.container}>
      <Map
        mapStyle={MAP_STYLE}
        onDidFinishLoadingMap={() => setStatus(`Mapa načtena, ${entrances.length} výstupů (${STATION})`)}
        onDidFailLoadingMap={() => setStatus("Mapu se nepodařilo načíst (internet? adresa stylu?)")}
      >
        <Camera initialViewState={{ center, zoom: 15.5 }} />
        <GeoJSONSource id="entrances" data={points}>
          <Layer
            id="entrances-circles"
            type="circle"
            source="entrances"
            paint={{
              "circle-radius": 7,
              "circle-color": "#e63946",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#ffffff",
            }}
          />
        </GeoJSONSource>
      </Map>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{status}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  badge: {
    position: "absolute",
    top: 48,
    left: 12,
    right: 12,
    padding: 8,
    borderRadius: 8,
    backgroundColor: "rgba(0,0,0,0.7)",
  },
  badgeText: { color: "#fff", textAlign: "center" },
});
