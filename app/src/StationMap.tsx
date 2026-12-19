/**
 * Obrazovka s mapou vybrané stanice: všechny výstupy na mapě a jejich seznam pod ní.
 * Mapu vykresluje MapLibre React Native v11 (Map, Camera, GeoJSONSource, Layer).
 */
import { useEffect } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Camera, GeoJSONSource, Layer, Map } from "@maplibre/maplibre-react-native";
import { TYPE_COLORS, TYPE_NAMES, type Station } from "./data";
import { LineBadge } from "./LineBadge";

// Styl podkladové mapy OpenFreeMap (bez API klíče)
const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

type Props = { station: Station; onBack: () => void };

// Počáteční pohled: celý obdélník s výstupy stanice. U stanic s jediným nebo velmi blízkými
// výstupy by se mapa přiblížila příliš, proto se tam použije střed a pevné přiblížení.
function initialView(station: Station) {
  const [west, south, east, north] = station.bounds;
  if (east - west < 0.001 && north - south < 0.0007) {
    return { center: [station.center.lon, station.center.lat] as [number, number], zoom: 17 };
  }
  return { bounds: station.bounds, padding: { top: 50, right: 40, bottom: 50, left: 40 } };
}

export function StationMap({ station, onBack }: Props) {
  // systémové tlačítko Zpět na Androidu vrátí na seznam stanic místo zavření aplikace
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  // výstupy jako GeoJSON (pořadí souřadnic je [délka, šířka])
  const points = {
    type: "FeatureCollection" as const,
    features: station.entrances.map((e) => ({
      type: "Feature" as const,
      properties: { exit: e.exit, color: TYPE_COLORS[e.type] },
      geometry: { type: "Point" as const, coordinates: [e.lon, e.lat] },
    })),
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹ Zpět</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {station.name}
        </Text>
        <View style={styles.lines}>
          {station.lines.map((l) => (
            <LineBadge key={l} line={l} />
          ))}
        </View>
      </View>

      <View style={styles.map}>
        <Map mapStyle={MAP_STYLE}>
          <Camera initialViewState={initialView(station)} />
          <GeoJSONSource id="entrances" data={points}>
            <Layer
              id="entrances-circles"
              type="circle"
              source="entrances"
              paint={{
                "circle-radius": 8,
                "circle-color": ["get", "color"],
                "circle-stroke-width": 2,
                "circle-stroke-color": "#ffffff",
              }}
            />
            <Layer
              id="entrances-labels"
              type="symbol"
              source="entrances"
              layout={{
                "text-field": ["get", "exit"],
                "text-font": ["Noto Sans Bold"],
                "text-size": 13,
                "text-offset": [0, -1.5],
                "text-allow-overlap": true,
              }}
              paint={{ "text-color": "#111", "text-halo-color": "#fff", "text-halo-width": 2 }}
            />
          </GeoJSONSource>
        </Map>
      </View>

      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
        <Text style={styles.notice}>Data nezachycují dočasná uzavření výstupů.</Text>
        {station.entrances.map((e) => (
          <View key={e.id ?? `${e.lat},${e.lon}`} style={styles.entrance}>
            <View style={[styles.dot, { backgroundColor: TYPE_COLORS[e.type] }]} />
            <Text style={styles.exit}>{e.exit || "–"}</Text>
            <View style={styles.entranceText}>
              <Text style={styles.description}>{e.description}</Text>
              {e.type !== "street" && <Text style={styles.type}>{TYPE_NAMES[e.type]}</Text>}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  back: { paddingRight: 12 },
  backText: { fontSize: 17, color: "#1d4ed8" },
  title: { flex: 1, fontSize: 20, fontWeight: "700", color: "#111" },
  lines: { flexDirection: "row" },
  map: { flex: 3 },
  panel: { flex: 2, borderTopWidth: 1, borderTopColor: "#ddd" },
  panelContent: { padding: 12, paddingBottom: 32 },
  notice: { fontSize: 12, color: "#a15c00", marginBottom: 8 },
  entrance: { flexDirection: "row", alignItems: "flex-start", paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5, marginRight: 8 },
  exit: { width: 36, fontWeight: "700", color: "#111" },
  entranceText: { flex: 1 },
  description: { fontSize: 14, color: "#222" },
  type: { fontSize: 12, color: "#666", marginTop: 1 },
});
