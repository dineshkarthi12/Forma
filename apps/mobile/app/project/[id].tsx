import * as ImagePicker from "expo-image-picker";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { MediaGrid } from "@/components/MediaGrid";
import { Banner, Button, Empty, Screen } from "@/components/ui";
import { api } from "@/lib/api";
import { uploadPicked } from "@/lib/upload";
import { c, t } from "@/lib/theme";
import { useLoad } from "@/lib/useLoad";
import { useRealtimeEvent } from "@/lib/realtime";

interface Progress { name: string; fraction: number; error?: string; done?: boolean }

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useLoad(() => api.project(id), [id]);
  const wid = project.data?.workspaceId;
  const media = useLoad(() => (wid ? api.media(wid, { projectId: id, limit: 100 }) : Promise.resolve(null)), [wid, id]);
  const [uploads, setUploads] = useState<Progress[]>([]);
  // Thumbnails appear as soon as the server finishes processing.
  useRealtimeEvent("media.updated", (e) => { if (e.projectId === id) void media.reload(); });
  const [permission, setPermission] = useState<string | null>(null);

  const pick = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setPermission(camera ? "Camera access is off. Enable it in Settings to capture new media." : "Photo library access is off. Enable it in Settings to add media.");
      return;
    }
    setPermission(null);
    const res = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images", "videos"], quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, quality: 1, exif: true });
    if (res.canceled || !wid) return;
    for (const asset of res.assets) {
      const name = asset.fileName ?? "media";
      setUploads((u) => [...u, { name, fraction: 0 }]);
      const set = (p: Partial<Progress>) => setUploads((u) => u.map((x) => (x.name === name ? { ...x, ...p } : x)));
      try {
        await uploadPicked(asset, { workspaceId: wid, projectId: id, onProgress: (p) => set({ fraction: p.fraction }) });
        set({ done: true, fraction: 1 });
        void media.reload();
      } catch (e) {
        set({ error: (e as Error).message });
      }
    }
  };

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: project.data?.name ?? "Project" }} />
      <ScrollView refreshControl={<RefreshControl refreshing={media.loading} onRefresh={media.reload} />} contentContainerStyle={{ paddingVertical: 16, gap: 12 }}>
        {project.error ? <Banner tone="danger">{project.error}</Banner> : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="Add from library" onPress={() => pick(false)} style={{ flex: 1 }} />
          <Button title="Camera" variant="secondary" onPress={() => pick(true)} />
        </View>
        {permission ? <Banner tone="warning">{permission}</Banner> : null}
        {uploads.map((u) => (
          <View key={u.name} accessibilityLabel={`Upload ${u.name} ${u.error ? "failed" : u.done ? "complete" : `${Math.round(u.fraction * 100)} percent`}`}>
            <Text style={[t.text.bodySm, { color: u.error ? c.danger : c.text }]}>{u.name} — {u.error ?? (u.done ? "Uploaded" : `${Math.round(u.fraction * 100)}%`)}</Text>
            {!u.done && !u.error ? <View style={{ height: 4, backgroundColor: c.surface2, borderRadius: 2, marginTop: 4 }}><View style={{ height: 4, borderRadius: 2, backgroundColor: c.brand2, width: `${u.fraction * 100}%` }} /></View> : null}
          </View>
        ))}
        {media.data && media.data.items.length === 0 ? <Empty title="No media in this project" body="Add photos or video from this device. Uploads resume if your connection drops." /> : <MediaGrid items={media.data?.items ?? []} onOpen={(a) => {
          if ((a.kind === "IMAGE" || a.kind === "RAW") && a.status === "READY") router.push({ pathname: "/photo/[id]", params: { id: a.id, project: id } });
        }} />}
        <Text style={[t.text.caption, { color: c.textSecondary }]}>Tap a photo to edit it. Video editing on mobile is not available yet — use web or desktop.</Text>
      </ScrollView>
    </Screen>
  );
}
