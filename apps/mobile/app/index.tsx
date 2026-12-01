import AsyncStorage from "@react-native-async-storage/async-storage";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

export default function Index() {
  const { user } = useAuth();
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => { void AsyncStorage.getItem("forma.onboarded").then((v) => setSeen(v === "1")); }, []);
  if (seen === null) return null;
  if (user) return <Redirect href="/(tabs)" />;
  return <Redirect href={seen ? "/(auth)/sign-in" : "/onboarding"} />;
}
