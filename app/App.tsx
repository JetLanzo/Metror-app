/**
 * Metror – výběr stanice metra a mapa jejích výstupů.
 *
 * Obrazovky se zatím přepínají jednoduše přes stav v této komponentě (bez knihovny pro
 * navigaci, aby nebylo nutné sestavovat novou vývojovou aplikaci). Ve výstupu 3 se to
 * nahradí navigací mezi obrazovkami (Expo Router).
 *
 * Data (assets/stanice.json) vytváří skript data-tools/update-data.ts.
 */
import { useCallback, useState } from "react";
import { Platform, StatusBar as NativeStatusBar, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import type { Station } from "./src/data";
import { StationList } from "./src/StationList";
import { StationMap } from "./src/StationMap";

export default function App() {
  const [station, setStation] = useState<Station | null>(null);
  const goBack = useCallback(() => setStation(null), []);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      {station ? <StationMap station={station} onBack={goBack} /> : <StationList onSelect={setStation} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
    // obsah začne pod stavovým řádkem telefonu (Android jeho výšku zná, iOS neověřeno)
    paddingTop: Platform.OS === "android" ? (NativeStatusBar.currentHeight ?? 0) : 47,
  },
});
