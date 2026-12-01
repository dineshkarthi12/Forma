import { RefreshControl, ScrollView } from "react-native";
import { MediaGrid } from "@/components/MediaGrid";
import { Banner, Empty, Screen, Title } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLoad } from "@/lib/useLoad";

export default function Media() {
  const { workspace } = useAuth();
  const media = useLoad(() => api.media(workspace!.id, { limit: 100 }), [workspace?.id]);
  return (
    <Screen>
      <ScrollView refreshControl={<RefreshControl refreshing={media.loading} onRefresh={media.reload} />} contentContainerStyle={{ paddingBottom: 24 }}>
        <Title sub="Everything in this workspace">Media</Title>
        {media.error ? <Banner tone="danger">{media.error}</Banner> : null}
        {media.data && media.data.items.length === 0 ? <Empty title="No media yet" body="Open a project to add photos and videos from this device." /> : <MediaGrid items={media.data?.items ?? []} />}
      </ScrollView>
    </Screen>
  );
}
