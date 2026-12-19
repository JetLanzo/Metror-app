/**
 * Obrazovka se seznamem všech stanic a vyhledáváním podle názvu.
 */
import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { dataUpdatedAt, exitsLabel, formatDate, plain, stations, type Station } from "./data";
import { LineBadge } from "./LineBadge";

type Props = { onSelect: (station: Station) => void };

export function StationList({ onSelect }: Props) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => stations.filter((s) => plain(s.name).includes(plain(query))),
    [query],
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Metror</Text>
        <Text style={styles.subtitle}>Vyber stanici a uvidíš její výstupy</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Hledat stanici…"
          placeholderTextColor="#888"
          style={styles.search}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(s) => String(s.id)}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onSelect(item)}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <View style={styles.lines}>
              {item.lines.map((l) => (
                <LineBadge key={l} line={l} />
              ))}
            </View>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.count}>{exitsLabel(item.entrances.length)}</Text>
          </Pressable>
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={<Text style={styles.empty}>Žádná stanice neodpovídá „{query}“.</Text>}
      />

      {dataUpdatedAt && (
        <Text style={styles.footer}>
          Data: IPR Praha (CC BY 4.0), stav k {formatDate(dataUpdatedAt)}
          {"\n"}Polohy výstupů: © přispěvatelé OpenStreetMap (ODbL)
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  title: { fontSize: 28, fontWeight: "700", color: "#111" },
  subtitle: { fontSize: 15, color: "#555", marginTop: 2 },
  search: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: "#111",
  },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  rowPressed: { backgroundColor: "#f0f0f0" },
  lines: { flexDirection: "row", width: 52 },
  name: { flex: 1, fontSize: 17, color: "#111" },
  count: { fontSize: 13, color: "#777" },
  separator: { height: 1, backgroundColor: "#eee", marginLeft: 16 },
  empty: { padding: 16, color: "#777" },
  footer: { fontSize: 12, color: "#777", textAlign: "center", paddingVertical: 8, paddingBottom: 16 },
});
