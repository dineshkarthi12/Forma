import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { Button, Screen } from "@/components/ui";
import { c, t } from "@/lib/theme";

const SLIDES = [
  { title: "Create Without Limits.", body: "Photo, video, colour and AI tools in one professional studio." },
  { title: "Capture and upload anywhere", body: "Send photos and video from your phone straight into your projects, with resumable uploads." },
  { title: "One account, every device", body: "Start on desktop, review on the web and keep up on your phone." },
];

export default function Onboarding() {
  const [i, setI] = useState(0);
  const done = async () => {
    await AsyncStorage.setItem("forma.onboarded", "1");
    router.replace("/(auth)/sign-up");
  };
  const s = SLIDES[i]!;
  return (
    <Screen edges={["top", "bottom"]}>
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <Image source={require("../assets/icon.png")} style={{ width: 120, height: 120, borderRadius: 28 }} accessibilityLabel="FORMA" />
        <Text style={[t.text.h1, { color: c.text, textAlign: "center", marginTop: 32 }]}>{s.title}</Text>
        <Text style={[t.text.body, { color: c.textSecondary, textAlign: "center", marginTop: 12, maxWidth: 320 }]}>{s.body}</Text>
        <View style={{ flexDirection: "row", gap: 6, marginTop: 24 }} accessibilityLabel={`Step ${i + 1} of ${SLIDES.length}`}>
          {SLIDES.map((_, k) => <View key={k} style={{ width: k === i ? 20 : 6, height: 6, borderRadius: 3, backgroundColor: k === i ? c.brand2 : c.border }} />)}
        </View>
      </View>
      <View style={{ gap: 8, paddingBottom: 16 }}>
        <Button title={i < SLIDES.length - 1 ? "Next" : "Get started"} onPress={() => (i < SLIDES.length - 1 ? setI(i + 1) : void done())} />
        <Button title="I already have an account" variant="ghost" onPress={async () => { await AsyncStorage.setItem("forma.onboarded", "1"); router.replace("/(auth)/sign-in"); }} />
      </View>
    </Screen>
  );
}
