"use client";
import { Button, Card, ErrorState, Logo, Spinner } from "@forma/ui";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [info, setInfo] = useState<{ workspaceName: string; invitedBy: string; role: string; email: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.previewInvite(token).then(setInfo, (e) => setErr(errorMessage(e))); }, [token]);
  return (
    <main id="main" className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md space-y-4 p-6">
        <Logo />
        {err ? <ErrorState message={err} /> : !info ? <Spinner /> : (
          <>
            <h1 className="text-h3">{info.invitedBy} invited you to {info.workspaceName}</h1>
            <p className="text-body-sm text-text-secondary">Role: {info.role.toLowerCase()} · sent to {info.email}</p>
            <Button variant="primary" className="w-full" loading={busy} onClick={async () => {
              setBusy(true);
              try { await api.acceptInvite(token); router.push("/app/team"); }
              catch (e) { const m = errorMessage(e); if (/Sign in/.test(m)) router.push(`/signin?next=/app`); else { setErr(m); setBusy(false); } }
            }}>Accept invitation</Button>
            <p className="text-center text-caption text-text-secondary">Not signed in? <Link className="text-brand2" href="/signup">Create an account</Link> with {info.email} first.</p>
          </>
        )}
      </Card>
    </main>
  );
}
