import { formatBytes } from "@forma/shared";
import { router } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { Banner, Card, Empty, Screen, Title } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { c, t } from "@/lib/theme";
import { useLoad } from "@/lib/useLoad";

export default function Home() {
  const { user, workspace } = useAuth();
  const projects = useLoad(() => api.projects(workspace!.id, { limit: 6 }), [workspace?.id]);
  return (
    <Screen>
      <FlatList
        data={projects.data?.items ?? []}
        keyExtractor={(p) => p.id}
        refreshControl={<RefreshControl refreshing={projects.loading} onRefresh={projects.reload} tintColor={c.brand2} />}
        ListHeaderComponent={
          <>
            <Title sub={workspace?.name}>{`Hello, ${user?.name.split(" ")[0]}`}</Title>
            {projects.error ? <Banner tone="danger">{projects.error}</Banner> : null}
            <Card style={{ marginBottom: 16 }}>
              <Text style={[t.text.label, { color: c.textSecondary }]}>STORAGE</Text>
              <Text style={[t.text.h4, { color: c.text, marginTop: 4 }]}>{formatBytes(workspace?.storageUsedBytes ?? 0)} of {formatBytes(workspace?.storageLimitBytes ?? 0)}</Text>
              <View style={{ height: 6, backgroundColor: c.surface2, borderRadius: 3, marginTop: 8 }}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.brand2, width: `${Math.min(100, ((workspace?.storageUsedBytes ?? 0) / (workspace?.storageLimitBytes || 1)) * 100)}%` }} />
              </View>
            </Card>
            <Text style={[t.text.h4, { color: c.text, marginBottom: 8 }]}>Recent projects</Text>
          </>
        }
        ListEmptyComponent={projects.loading ? null : <Empty title="No projects yet" body="Create a project on the Projects tab, then add photos and videos from your phone." />}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.name}`} onPress={() => router.push(`/project/${item.id}`)}>
            <Card style={{ marginBottom: 8 }}>
              <Text style={[t.text.body, { color: c.text, fontWeight: "600" }]}>{item.name}</Text>
              <Text style={[t.text.caption, { color: c.textSecondary }]}>{item.kind.toLowerCase()} · v{item.headVersion} · {item.status.replace("_", " ").toLowerCase()}</Text>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}
