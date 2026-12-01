"use client";
import { ROLES, can, type Role } from "@forma/shared";
import { Button, Card, Field, Input, Select, useToast } from "@forma/ui";
import { useState } from "react";
import { PageTitle } from "@/components/app/AppShell";
import { api, errorMessage } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useSession } from "@/lib/session";

const label = (r: string) => r.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export default function Team() {
  const { workspace, user } = useSession();
  const toast = useToast();
  const members = useAsync(() => api.members(workspace.id), [workspace.id]);
  const invites = useAsync(() => (can(workspace.role, "members.invite") ? api.invites(workspace.id) : Promise.resolve([])), [workspace.id]);
  const activity = useAsync(() => api.activity(workspace.id), [workspace.id]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("EDITOR");
  const [link, setLink] = useState<string | null>(null);
  const canManage = can(workspace.role, "members.manage");
  return (
    <div className="mx-auto max-w-[1100px] p-4 md:p-8">
      <PageTitle title="Team" description={`Your role: ${label(workspace.role)}. Permissions are enforced by the server.`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ul className="divide-y divide-border">
            {members.data?.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-caption font-semibold text-brand">{m.name[0]}</span>
                <div className="min-w-0 flex-1"><p className="text-body-sm font-medium">{m.name}{m.userId === user.id && " (you)"}</p><p className="text-caption text-text-secondary">{m.email}</p></div>
                {canManage && m.userId !== user.id ? (
                  <Select aria-label={`Role for ${m.name}`} className="w-40" value={m.role} onChange={async (e) => {
                    try { await api.setMemberRole(workspace.id, m.userId, e.target.value as Role); void members.reload(); } catch (err) { toast({ title: errorMessage(err), tone: "danger" }); }
                  }}>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</Select>
                ) : <span className="text-body-sm text-text-secondary">{label(m.role)}</span>}
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-4">
          {can(workspace.role, "members.invite") && (
            <Card className="space-y-3 p-4">
              <h2 className="text-h4 text-text">Invite someone</h2>
              <Field label="Email">{(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
              <Field label="Role">{(p) => <Select {...p} value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.filter((r) => r !== "OWNER").map((r) => <option key={r} value={r}>{label(r)}</option>)}</Select>}</Field>
              <Button variant="primary" disabled={!email} onClick={async () => {
                try { const r = await api.invite(workspace.id, { email, role: role as Exclude<Role, "OWNER"> }); setLink(`${window.location.origin}/invite/${r.token}`); setEmail(""); void invites.reload(); }
                catch (e) { toast({ title: "Couldn't invite", description: errorMessage(e), tone: "danger" }); }
              }}>Create invitation</Button>
              {link && <div className="rounded-md bg-surface2 p-2 text-caption"><p className="text-text-secondary">Email delivery isn&apos;t configured yet — send this link yourself:</p><p className="mt-1 break-all font-mono">{link}</p></div>}
              {invites.data && invites.data.length > 0 && <ul className="text-caption text-text-secondary">{invites.data.map((i) => <li key={i.id}>Pending: {i.email} ({label(i.role)})</li>)}</ul>}
            </Card>
          )}
          <Card className="p-4">
            <h2 className="text-h4 text-text">Activity</h2>
            <ul className="mt-2 space-y-1.5">{activity.data?.items.slice(0, 15).map((a) => <li key={a.id} className="text-caption"><span className="font-medium text-text">{a.actorName}</span> <span className="text-text-secondary">{a.action.replace(".", " ").replace("_", " ")} · {new Date(a.createdAt).toLocaleString()}</span></li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
