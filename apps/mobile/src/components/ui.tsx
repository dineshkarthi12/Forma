import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { c, t } from "@/lib/theme";

export function Screen({ children, padded = true, edges = ["top"] }: { children: ReactNode; padded?: boolean; edges?: Array<"top" | "bottom"> }) {
  return <SafeAreaView edges={edges} style={[s.screen, padded && { paddingHorizontal: t.spacing[4] }]}>{children}</SafeAreaView>;
}

export function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <View style={{ marginTop: t.spacing[4], marginBottom: t.spacing[4] }}>
      <Text style={[t.text.h2, { color: c.text }]} accessibilityRole="header">{children}</Text>
      {sub ? <Text style={[t.text.bodySm, { color: c.textSecondary, marginTop: 4 }]}>{sub}</Text> : null}
    </View>
  );
}

export function Button({ title, onPress, variant = "primary", loading, disabled, style }: { title: string; onPress: () => void; variant?: "primary" | "secondary" | "ghost"; loading?: boolean; disabled?: boolean; style?: ViewStyle }) {
  const bg = variant === "primary" ? c.brand : variant === "secondary" ? c.surface : "transparent";
  const fg = variant === "primary" ? c.textOnBrand : c.text;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || loading, busy: loading }} onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [s.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1, borderWidth: variant === "secondary" ? 1 : 0 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[t.text.body, { color: fg, fontWeight: "600" }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, error, ...rest }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ marginBottom: t.spacing[3] }}>
      <Text style={[t.text.label, { color: c.text, marginBottom: 6 }]}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.textMuted} style={[s.input, error ? { borderColor: c.danger } : null]} {...rest} />
      {error ? <Text accessibilityRole="alert" style={[t.text.caption, { color: c.danger, marginTop: 4 }]}>{error}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Banner({ tone = "info", children }: { tone?: "info" | "danger" | "warning"; children: ReactNode }) {
  const bg = tone === "danger" ? c.dangerSoft : tone === "warning" ? c.warningSoft : c.infoSoft;
  const fg = tone === "danger" ? c.danger : tone === "warning" ? c.warning : c.info;
  return <View accessibilityRole={tone === "danger" ? "alert" : undefined} style={{ backgroundColor: bg, padding: 12, borderRadius: t.radius.md, marginBottom: 12 }}><Text style={[t.text.bodySm, { color: fg }]}>{children}</Text></View>;
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 48 }}>
      <Text style={[t.text.h4, { color: c.text }]}>{title}</Text>
      {body ? <Text style={[t.text.bodySm, { color: c.textSecondary, textAlign: "center", marginTop: 6, maxWidth: 280 }]}>{body}</Text> : null}
      {action ? <View style={{ marginTop: 16 }}>{action}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  button: { minHeight: t.sizes.touchTarget, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, borderColor: c.border },
  input: { minHeight: t.sizes.touchTarget, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, borderRadius: t.radius.md, paddingHorizontal: 12, fontSize: 16, color: c.text },
  card: { backgroundColor: c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: c.border, padding: t.spacing[4] },
});
