"use client";
import { Button, Field, Input } from "@forma/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      if (mode === "signup") await api.signUp({ name: String(f.get("name")), email: String(f.get("email")), password: String(f.get("password")) });
      else await api.signIn(String(f.get("email")), String(f.get("password")));
      const next = params.get("next");
      router.replace(next && next.startsWith("/app") ? next : "/app");
    } catch (err) {
      const details = (err as { details?: Array<{ path: string; message: string }> }).details;
      if (Array.isArray(details)) setFieldErrors(Object.fromEntries(details.map((d) => [d.path, d.message])));
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <h1 className="text-h2 text-text">{mode === "signin" ? "Welcome back" : "Create your studio"}</h1>
        <p className="mt-1 text-body-sm text-text-secondary">{mode === "signin" ? "Sign in to continue to FORMA." : "Free plan with 5 GB of storage. No card required."}</p>
      </div>
      {mode === "signup" && (
        <Field label="Full name" error={fieldErrors.name}>{(p) => <Input {...p} name="name" autoComplete="name" required />}</Field>
      )}
      <Field label="Email" error={fieldErrors.email}>{(p) => <Input {...p} name="email" type="email" autoComplete="email" required />}</Field>
      <Field label="Password" error={fieldErrors.password} hint={mode === "signup" ? "At least 10 characters with a letter and a number." : undefined}>
        {(p) => <Input {...p} name="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required />}
      </Field>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-body-sm text-danger">{error}</p>}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{mode === "signin" ? "Sign in" : "Create account"}</Button>
      <p className="text-center text-body-sm text-text-secondary">
        {mode === "signin" ? <>New to FORMA? <Link className="font-medium text-brand2 hover:underline" href="/signup">Create an account</Link></> : <>Already have an account? <Link className="font-medium text-brand2 hover:underline" href="/signin">Sign in</Link></>}
      </p>
    </form>
  );
}
