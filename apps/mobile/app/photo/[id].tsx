import {
  BUILT_IN_PRESETS, defaultPhotoEdit, maxCropForStraighten, orientedSize, patchPhotoEdit, renderPhoto,
  type PhotoEdit, type PhotoEditPatch, type RgbaImage,
} from "@forma/image-engine";
import { AlphaType, Canvas, ColorType, Image as SkiaImage, Skia, type SkImage } from "@shopify/react-native-skia";
import * as Linking from "expo-linking";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { TouchSlider } from "@/components/TouchSlider";
import { Banner, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { MobileProjectDoc } from "@/lib/project-doc";
import { useRealtimeEvent } from "@/lib/realtime";
import { c, t } from "@/lib/theme";

/** Long edge of the on-device editing proxy. Full resolution is rendered on the server at export. */
const PROXY_EDGE = 720;
type Tool = "light" | "colour" | "detail" | "crop" | "presets";

async function loadProxy(url: string): Promise<RgbaImage> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
  if (!img) throw new Error("Could not decode this image");
  const k = Math.min(1, PROXY_EDGE / Math.max(img.width(), img.height()));
  const w = Math.max(1, Math.round(img.width() * k));
  const h = Math.max(1, Math.round(img.height() * k));
  const surface = Skia.Surface.Make(w, h);
  if (!surface) throw new Error("Could not allocate an image buffer");
  surface.getCanvas().drawImageRect(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
  surface.flush();
  const px = surface.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) throw new Error("Could not read image pixels");
  return { width: w, height: h, data: new Uint8ClampedArray((px as Uint8Array).buffer) };
}

function toSkImage(img: RgbaImage): SkImage | null {
  return Skia.Image.MakeImage(
    { width: img.width, height: img.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength)),
    img.width * 4,
  );
}

export default function MobilePhotoEditor() {
  const { id, project } = useLocalSearchParams<{ id: string; project: string }>();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const docRef = useMemo(() => new MobileProjectDoc(project), [project]);
  const [proxy, setProxy] = useState<RgbaImage | null>(null);
  const [edit, setEdit] = useState<PhotoEdit>(defaultPhotoEdit());
  const [image, setImage] = useState<SkImage | null>(null);
  const [original, setOriginal] = useState<SkImage | null>(null);
  const [comparing, setComparing] = useState(false);
  const [tool, setTool] = useState<Tool>("light");
  const [name, setName] = useState("Photo");
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<"saved" | "saving" | "dirty" | "error">("saved");
  const [exportJob, setExportJob] = useState<{ id: string; status: string; progress: number } | null>(null);
  const history = useRef<PhotoEdit[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // load asset preview + saved edit
  useEffect(() => {
    let alive = true;
    (async () => {
      const [asset, doc] = await Promise.all([api.asset(id), docRef.load()]);
      if (!alive) return;
      setName(asset.name);
      if (!asset.previewUrl) throw new Error("This photo is still processing. Try again in a moment.");
      const img = await loadProxy(asset.previewUrl);
      if (!alive) return;
      setProxy(img);
      setOriginal(toSkImage(img));
      setEdit(doc.photos[id]?.edit ?? defaultPhotoEdit());
    })().catch((e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, [id, docRef]);

  // latest-wins render of the proxy with the shared engine
  const rendering = useRef(false);
  const pending = useRef<PhotoEdit | null>(null);
  const renderNow = useCallback((e: PhotoEdit, skipDetail: boolean) => {
    if (!proxy) return;
    pending.current = e;
    if (rendering.current) return;
    rendering.current = true;
    requestAnimationFrame(() => {
      const next = pending.current!;
      pending.current = null;
      try {
        setImage(toSkImage(renderPhoto(proxy, next, { skipDetail, detailScale: proxy.width / 4000 })));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        rendering.current = false;
        if (pending.current) renderNow(pending.current, skipDetail);
      }
    });
  }, [proxy]);
  useEffect(() => { renderNow(edit, false); }, [proxy]); // eslint-disable-line react-hooks/exhaustive-deps

  const scheduleSave = (next: PhotoEdit) => {
    setSave("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSave("saving");
      try {
        const r = await docRef.savePhotoEdit(id, next);
        setSave("saved");
        if (r.merged) setError("Another device edited this project; changes were merged.");
      } catch (e) {
        setSave("error");
        setError((e as Error).message);
      }
    }, 1200);
  };
  const live = (patch: PhotoEditPatch) => {
    const next = patchPhotoEdit(edit, patch);
    setEdit(next);
    renderNow(next, true);
  };
  const commit = (patch?: PhotoEditPatch) => {
    const next = patch ? patchPhotoEdit(edit, patch) : edit;
    history.current.push(edit);
    if (history.current.length > 50) history.current.shift();
    setEdit(next);
    renderNow(next, false);
    scheduleSave(next);
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    setEdit(prev);
    renderNow(prev, false);
    scheduleSave(prev);
  };

  useRealtimeEvent("export.updated", (e) => {
    if (exportJob && e.exportJobId === exportJob.id) setExportJob({ id: e.exportJobId, status: e.status, progress: e.progress });
  });
  const startExport = async () => {
    try {
      if (saveTimer.current) { clearTimeout(saveTimer.current); await docRef.savePhotoEdit(id, edit); setSave("saved"); }
      const job = await api.createPhotoExport(project, { assetId: id, format: "jpeg", quality: 92 });
      setExportJob({ id: job.id, status: job.status, progress: 0 });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const openExport = async () => {
    if (!exportJob) return;
    const j = await api.exportJob(exportJob.id);
    if (j.outputUrl) await Linking.openURL(j.outputUrl);
  };

  const slider = (key: keyof PhotoEdit["basic"], label: string, min = -100, max = 100, step = 1) => (
    <TouchSlider key={key} label={label} min={min} max={max} step={step} value={edit.basic[key]}
      format={key === "exposure" ? (v) => `${v > 0 ? "+" : ""}${v.toFixed(2)} EV` : undefined}
      onChange={(v) => live({ basic: { [key]: v } })} onCommit={(v) => commit({ basic: { [key]: v } })} />
  );
  const oriented = proxy ? orientedSize(proxy.width, proxy.height, edit.geometry.orientation) : { width: 1, height: 1 };
  const aspect = (ratio: number | null) => {
    const r = ratio ?? oriented.width / oriented.height;
    commit({ geometry: { crop: maxCropForStraighten(oriented.width, oriented.height, edit.geometry.straighten, r) } });
  };
  const shown = comparing ? original : image;
  const viewH = Math.min(screenH * 0.48, 520);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{
        title: name,
        headerRight: () => (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text style={[t.text.caption, { color: save === "error" ? c.danger : c.textSecondary }]}>{save === "saved" ? "Saved" : save === "saving" ? "Saving…" : save === "dirty" ? "Edited" : "Not saved"}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Undo" onPress={undo} disabled={!history.current.length} hitSlop={10}>
              <Text style={[t.text.body, { color: history.current.length ? c.brand2 : c.textMuted }]}>Undo</Text>
            </Pressable>
          </View>
        ),
      }} />
      {error ? <View style={{ paddingHorizontal: 16, paddingTop: 8 }}><Banner tone="warning">{error}</Banner></View> : null}
      <Pressable accessibilityRole="image" accessibilityLabel={comparing ? "Original photo" : "Edited photo. Press and hold to compare with the original."}
        onPressIn={() => setComparing(true)} onPressOut={() => setComparing(false)}
        style={{ height: viewH, backgroundColor: c.canvas, alignItems: "center", justifyContent: "center" }}>
        {shown ? (
          <Canvas style={{ width: screenW, height: viewH }}>
            <SkiaImage image={shown} x={8} y={8} width={screenW - 16} height={viewH - 16} fit="contain" />
          </Canvas>
        ) : !error ? <ActivityIndicator color={c.brand2} /> : null}
        {comparing ? <Text style={[t.text.caption, { position: "absolute", top: 12, left: 12, color: "#fff", backgroundColor: "rgba(36,44,43,0.7)", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 }]}>Before</Text> : null}
      </Pressable>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 6, paddingVertical: 8 }} accessibilityRole="tablist">
        {(["light", "colour", "detail", "crop", "presets"] as const).map((k) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tool === k }} onPress={() => setTool(k)}
            style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: "center", backgroundColor: tool === k ? c.accentSoft : c.surface2 }}>
            <Text style={[t.text.bodySm, { color: tool === k ? c.brand : c.textSecondary, fontWeight: "600" }]}>{k[0]!.toUpperCase() + k.slice(1)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
        {tool === "light" && <>{slider("exposure", "Exposure", -5, 5, 0.05)}{slider("contrast", "Contrast")}{slider("highlights", "Highlights")}{slider("shadows", "Shadows")}{slider("whites", "Whites")}{slider("blacks", "Blacks")}</>}
        {tool === "colour" && <>{slider("temperature", "Temperature")}{slider("tint", "Tint")}{slider("vibrance", "Vibrance")}{slider("saturation", "Saturation")}</>}
        {tool === "detail" && (
          <>
            <TouchSlider label="Sharpness" min={0} max={150} value={edit.detail.sharpenAmount} onChange={(v) => live({ detail: { sharpenAmount: v } })} onCommit={(v) => commit({ detail: { sharpenAmount: v } })} />
            <TouchSlider label="Noise reduction" min={0} max={100} value={edit.detail.denoise} onChange={(v) => live({ detail: { denoise: v } })} onCommit={(v) => commit({ detail: { denoise: v } })} />
            <TouchSlider label="Colour noise" min={0} max={100} value={edit.detail.colorDenoise} onChange={(v) => live({ detail: { colorDenoise: v } })} onCommit={(v) => commit({ detail: { colorDenoise: v } })} />
            <TouchSlider label="Vignette" min={-100} max={100} value={edit.effects.vignette} onChange={(v) => live({ effects: { vignette: v } })} onCommit={(v) => commit({ effects: { vignette: v } })} />
            <Text style={[t.text.caption, { color: c.textSecondary }]}>Detail is approximated on the preview; export renders it at full resolution.</Text>
          </>
        )}
        {tool === "crop" && (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              {([["Original", null], ["1:1", 1], ["4:5", 4 / 5], ["3:2", 3 / 2], ["16:9", 16 / 9]] as const).map(([l, r]) => (
                <Button key={l} title={l} variant="secondary" onPress={() => aspect(r)} />
              ))}
            </View>
            <TouchSlider label="Straighten" min={-45} max={45} step={0.5} value={edit.geometry.straighten} format={(v) => `${v.toFixed(1)}°`}
              onChange={(v) => live({ geometry: { straighten: v, crop: maxCropForStraighten(oriented.width, oriented.height, v) } })}
              onCommit={(v) => commit({ geometry: { straighten: v, crop: maxCropForStraighten(oriented.width, oriented.height, v) } })} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button title="Rotate left" variant="secondary" style={{ flex: 1 }} onPress={() => commit({ geometry: { orientation: ((edit.geometry.orientation + 270) % 360) as 0 | 90 | 180 | 270, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0 } })} />
              <Button title="Rotate right" variant="secondary" style={{ flex: 1 }} onPress={() => commit({ geometry: { orientation: ((edit.geometry.orientation + 90) % 360) as 0 | 90 | 180 | 270, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0 } })} />
              <Button title="Flip" variant="secondary" onPress={() => commit({ geometry: { flipH: !edit.geometry.flipH } })} />
            </View>
          </>
        )}
        {tool === "presets" && (
          <View style={{ gap: 8 }}>
            {BUILT_IN_PRESETS.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" onPress={() => commit({ ...(defaultPhotoEdit() as PhotoEditPatch), geometry: edit.geometry, layers: edit.layers, retouch: edit.retouch, overlays: edit.overlays, ...p.patch })}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: t.radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
                <Text style={[t.text.body, { color: c.text }]}>{p.name} <Text style={{ color: c.textMuted }}>· {p.group}</Text></Text>
              </Pressable>
            ))}
            <Button title="Reset all" variant="ghost" onPress={() => commit(defaultPhotoEdit() as PhotoEditPatch)} />
          </View>
        )}
        <View style={{ marginTop: 16 }}>
          {!exportJob || exportJob.status === "FAILED" ? (
            <Button title={exportJob?.status === "FAILED" ? "Export failed — try again" : "Export full resolution"} onPress={startExport} disabled={!proxy} />
          ) : exportJob.status === "SUCCEEDED" ? (
            <Button title="Open exported photo" onPress={openExport} />
          ) : (
            <Text style={[t.text.bodySm, { color: c.textSecondary, textAlign: "center" }]}>Rendering on FORMA servers… {Math.round(exportJob.progress * 100)}%</Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
