import { Alert, ScrollView, Text, View } from "react-native";
import { Button, Card, Screen, Title } from "@/components/ui";
import { API_URL, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { c, t } from "@/lib/theme";
import { useLoad } from "@/lib/useLoad";

export default function Profile() {
  const { user, workspace, signOut } = useAuth();
  const sessions = useLoad(() => api.sessions(), []);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 24, gap: 12 }}>
        <Title>Profile</Title>
        <Card>
          <Text style={[t.text.h4, { color: c.text }]}>{user?.name}</Text>
          <Text style={[t.text.bodySm, { color: c.textSecondary }]}>{user?.email}</Text>
          <Text style={[t.text.caption, { color: c.textSecondary, marginTop: 8 }]}>{workspace?.name} · {workspace?.plan.toLowerCase()} plan · {workspace?.role.toLowerCase()}</Text>
        </Card>
        <Card>
          <Text style={[t.text.label, { color: c.textSecondary, marginBottom: 8 }]}>SIGNED-IN DEVICES</Text>
          {sessions.data?.map((s) => (
            <View key={s.id} style={{ paddingVertical: 6 }}>
              <Text style={[t.text.bodySm, { color: c.text }]}>{s.client}{s.current ? " · this device" : ""}</Text>
              <Text style={[t.text.caption, { color: c.textSecondary }]}>Last used {new Date(s.lastUsedAt).toLocaleString()}</Text>
            </View>
          ))}
        </Card>
        <Text style={[t.text.caption, { color: c.textSecondary }]}>Server: {API_URL}</Text>
        <Button title="Sign out" variant="secondary" onPress={() => Alert.alert("Sign out?", "You'll need to sign in again to sync.", [{ text: "Cancel", style: "cancel" }, { text: "Sign out", style: "destructive", onPress: () => void signOut() }])} />
      </ScrollView>
    </Screen>
  );
}
