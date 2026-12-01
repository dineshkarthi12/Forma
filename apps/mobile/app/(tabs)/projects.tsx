import type { ProjectDto } from "@forma/shared";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { Banner, Button, Card, Empty, Field, Screen, Title } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { c, t } from "@/lib/theme";
import { useLoad } from "@/lib/useLoad";

export default function Projects() {
  const { workspace } = useAuth();
  const list = useLoad(() => api.projects(workspace!.id, { limit: 100 }), [workspace?.id]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ProjectDto["kind"]>("PHOTO");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    try {
      const p = await api.createProject(workspace!.id, { name: name.trim(), kind });
      setName("");
      router.push(`/project/${p.id}`);
      void list.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <FlatList
        data={list.data?.items ?? []}
        keyExtractor={(p) => p.id}
        refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}
        ListHeaderComponent={
          <>
            <Title>Projects</Title>
            <Card style={{ marginBottom: 16 }}>
              <Field label="New project" placeholder="Project name" value={name} onChangeText={setName} />
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }} accessibilityRole="radiogroup">
                {(["PHOTO", "VIDEO", "MIXED"] as const).map((k) => (
                  <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: kind === k }} onPress={() => setKind(k)}
                    style={{ paddingHorizontal: 14, minHeight: 36, justifyContent: "center", borderRadius: 18, backgroundColor: kind === k ? c.accentSoft : c.surface2 }}>
                    <Text style={[t.text.bodySm, { color: kind === k ? c.brand : c.textSecondary }]}>{k === "MIXED" ? "Photo & video" : k[0] + k.slice(1).toLowerCase()}</Text>
                  </Pressable>
                ))}
              </View>
              {error ? <Banner tone="danger">{error}</Banner> : null}
              <Button title="Create project" onPress={create} disabled={!name.trim()} loading={busy} />
            </Card>
          </>
        }
        ListEmptyComponent={list.loading ? null : <Empty title="No projects yet" />}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.name}`} onPress={() => router.push(`/project/${item.id}`)}>
            <Card style={{ marginBottom: 8 }}>
              <Text style={[t.text.body, { color: c.text, fontWeight: "600" }]}>{item.name}</Text>
              <Text style={[t.text.caption, { color: c.textSecondary }]}>{item.kind.toLowerCase()} · updated {new Date(item.updatedAt).toLocaleDateString()}</Text>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}
