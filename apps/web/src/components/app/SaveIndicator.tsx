import { Badge } from "@forma/ui";
import type { SaveState } from "@/lib/project-doc";

export function SaveIndicator({ state, error }: { state: SaveState; error?: string | null }) {
  const map = { loading: ["neutral", "Loading…"], saved: ["success", "Saved"], dirty: ["neutral", "Unsaved changes"], saving: ["info", "Saving…"], error: ["danger", "Not saved"] } as const;
  const [tone, label] = map[state];
  return <span title={error ?? undefined} aria-live="polite"><Badge tone={tone}>{label}</Badge></span>;
}
