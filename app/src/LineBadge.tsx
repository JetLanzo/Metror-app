import { StyleSheet, Text, View } from "react-native";
import { LINE_COLORS } from "./data";

// Barevný čtvereček s písmenem linky (A, B, C)
export function LineBadge({ line }: { line: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: LINE_COLORS[line] ?? "#888" }]}>
      <Text style={[styles.text, line === "B" && styles.textDark]}>{line}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { width: 22, height: 22, borderRadius: 4, alignItems: "center", justifyContent: "center", marginRight: 4 },
  text: { color: "#fff", fontWeight: "700", fontSize: 13 },
  textDark: { color: "#222" }, // žlutá linka B potřebuje tmavé písmo
});
