import { ApiClientError } from "@forma/api-client";
import { Link, router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text } from "react-native";
import { Banner, Button, Field, Screen, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { c, t } from "@/lib/theme";

export function AuthScreen({ mode }: { mode: "signin" | "signup" }) {
  const auth = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const signup = mode === "signup";
  const submit = async () => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      if (signup) await auth.signUp(name.trim(), email.trim(), password);
      else await auth.signIn(email.trim(), password);
      router.replace("/(tabs)");
    } catch (e) {
      const d = e instanceof ApiClientError && Array.isArray(e.details) ? (e.details as Array<{ path: string; message: string }>) : [];
      setFields(Object.fromEntries(d.map((x) => [x.path, x.message])));
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}>
          <Title sub={signup ? "Free plan with 5 GB of storage." : "Sign in to continue to FORMA."}>{signup ? "Create your studio" : "Welcome back"}</Title>
          {signup ? <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" error={fields.name} /> : null}
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={fields.email} />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={signup ? "new-password" : "current-password"} error={fields.password} />
          {error && !Object.keys(fields).length ? <Banner tone="danger">{error}</Banner> : null}
          <Button title={signup ? "Create account" : "Sign in"} onPress={submit} loading={busy} />
          <Link href={signup ? "/(auth)/sign-in" : "/(auth)/sign-up"} style={[t.text.bodySm, { color: c.brand2, textAlign: "center", marginTop: 20 }]}>
            <Text>{signup ? "Already have an account? Sign in" : "New to FORMA? Create an account"}</Text>
          </Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
