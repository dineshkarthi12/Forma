import { Redirect, Tabs } from "expo-router";
import { FolderKanban, Home, Images, User } from "lucide-react-native";
import { useAuth } from "@/lib/auth";
import { c } from "@/lib/theme";

export default function TabsLayout() {
  const { user } = useAuth();
  if (!user) return <Redirect href="/(auth)/sign-in" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.textSecondary, tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border } }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color }) => <Home color={color} size={22} /> }} />
      <Tabs.Screen name="projects" options={{ title: "Projects", tabBarIcon: ({ color }) => <FolderKanban color={color} size={22} /> }} />
      <Tabs.Screen name="media" options={{ title: "Media", tabBarIcon: ({ color }) => <Images color={color} size={22} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color }) => <User color={color} size={22} /> }} />
    </Tabs>
  );
}
