import type { MediaAssetDto } from "@forma/shared";
import { Image } from "expo-image";
import { Text, View, useWindowDimensions } from "react-native";
import { c, t } from "@/lib/theme";

/** Responsive thumbnail grid (2–5 columns by width). */
export function MediaGrid({ items }: { items: MediaAssetDto[] }) {
  const { width } = useWindowDimensions();
  const cols = width > 900 ? 5 : width > 600 ? 4 : width > 400 ? 3 : 2;
  const size = (width - 32 - (cols - 1) * 8) / cols;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((a) => (
        <View key={a.id} style={{ width: size }} accessible accessibilityLabel={`${a.name}, ${a.kind.toLowerCase()}, ${a.status.toLowerCase()}`}>
          <View style={{ width: size, height: size, borderRadius: t.radius.md, backgroundColor: c.surface2, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
            {a.thumbnailUrl ? <Image source={{ uri: a.thumbnailUrl }} style={{ width: "100%", height: "100%" }} contentFit="cover" transition={150} /> : <Text style={[t.text.caption, { color: c.textMuted }]}>{a.status === "PROCESSING" ? "Processing…" : a.kind}</Text>}
          </View>
          <Text numberOfLines={1} style={[t.text.caption, { color: c.text, marginTop: 4 }]}>{a.name}</Text>
        </View>
      ))}
    </View>
  );
}
