import { useRef, useState } from "react";
import { PanResponder, Text, View, type LayoutChangeEvent } from "react-native";
import { c, t } from "@/lib/theme";

/**
 * Touch slider (pure JS): drag anywhere on the track, double-tap the label to
 * reset. `onChange` fires while dragging, `onCommit` on release. Exposed to
 * screen readers as an adjustable control.
 */
export function TouchSlider({ label, value, min, max, step = 1, defaultValue = 0, onChange, onCommit, format }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
  format?: (v: number) => string;
}) {
  const width = useRef(1);
  const latest = useRef(value);
  latest.current = value;
  const [active, setActive] = useState(false);
  const lastTap = useRef(0);
  const snap = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const fromX = (x: number) => snap(min + (x / width.current) * (max - min));
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => { setActive(true); onChange(fromX(e.nativeEvent.locationX)); },
      onPanResponderMove: (e) => onChange(fromX(e.nativeEvent.locationX)),
      onPanResponderRelease: () => { setActive(false); onCommit(latest.current); },
      onPanResponderTerminate: () => { setActive(false); onCommit(latest.current); },
    }),
  ).current;
  const pct = ((value - min) / (max - min)) * 100;
  const zero = ((Math.min(max, Math.max(min, defaultValue)) - min) / (max - min)) * 100;
  const text = format ? format(value) : `${value > 0 && defaultValue > min ? "+" : ""}${Number.isInteger(step) ? value.toFixed(0) : value.toFixed(2)}`;
  return (
    <View style={{ paddingVertical: 6 }}
      accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        const v = snap(value + (e.nativeEvent.actionName === "increment" ? step * 5 : -step * 5));
        onChange(v);
        onCommit(v);
      }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={[t.text.bodySm, { color: c.textSecondary }]} onPress={() => {
          const now = Date.now();
          if (now - lastTap.current < 350) { onChange(defaultValue); onCommit(defaultValue); }
          lastTap.current = now;
        }}>{label}</Text>
        <Text style={[t.text.bodySm, { color: value !== defaultValue ? c.text : c.textMuted, fontVariant: ["tabular-nums"] }]}>{text}</Text>
      </View>
      <View {...pan.panHandlers} onLayout={(e: LayoutChangeEvent) => (width.current = e.nativeEvent.layout.width)} style={{ height: 36, justifyContent: "center" }}>
        <View style={{ height: 3, borderRadius: 2, backgroundColor: c.border }} />
        <View style={{ position: "absolute", height: 3, borderRadius: 2, backgroundColor: c.brand2, left: `${Math.min(pct, zero)}%`, width: `${Math.abs(pct - zero)}%` }} />
        <View style={{ position: "absolute", left: `${pct}%`, marginLeft: active ? -11 : -9, width: active ? 22 : 18, height: active ? 22 : 18, borderRadius: 11, backgroundColor: c.surface, borderWidth: 2, borderColor: c.brand2 }} />
      </View>
    </View>
  );
}
