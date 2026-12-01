import { z } from "zod";

/** Every IPC payload from the renderer is parsed with these schemas in the main process. */
export const schemas = {
  "media:import": z.object({ kinds: z.array(z.enum(["image", "video", "audio"])).min(1).default(["image", "video", "audio"]) }),
  "media:read": z.object({ id: z.string().min(1).max(64) }),
  "project:save": z.object({ document: z.record(z.unknown()), name: z.string().max(200), saveAs: z.boolean().default(false) }),
  "project:open": z.object({}).default({}),
  "project:autosave": z.object({ document: z.record(z.unknown()), name: z.string().max(200) }),
  "recovery:list": z.object({}).default({}),
  "recovery:restore": z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/) }),
  "recovery:discard": z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/) }),
  "render:start": z.object({ timeline: z.record(z.unknown()), preset: z.enum(["h264-2160p", "h264-1080p", "h264-720p", "prores-422-1080p", "audio-wav"]) }),
  "render:cancel": z.object({ id: z.string().max(64) }),
  "export:image": z.object({ bytes: z.instanceof(Uint8Array), suggestedName: z.string().max(200) }),
  "app:info": z.object({}).default({}),
} as const;

export type Channel = keyof typeof schemas;
export type Payload<C extends Channel> = z.input<(typeof schemas)[C]>;

export function parsePayload<C extends Channel>(channel: C, payload: unknown): z.output<(typeof schemas)[C]> {
  const s = schemas[channel];
  if (!s) throw new Error(`Unknown IPC channel ${channel}`);
  const r = s.safeParse(payload ?? {});
  if (!r.success) throw new Error(`Invalid ${channel} payload: ${r.error.issues[0]?.message}`);
  return r.data as z.output<(typeof schemas)[C]>;
}
