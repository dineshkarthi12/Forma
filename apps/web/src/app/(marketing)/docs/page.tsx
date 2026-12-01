import { DEFAULT_SHORTCUTS } from "@forma/editor-core";
import { PageHeader } from "@/components/marketing/PageHeader";

export const metadata = { title: "Documentation" };

const FORMATS = [
  ["Images", "JPEG, PNG, WebP, TIFF, AVIF", "HEIC: desktop/mobile upload only (server decoding not available)"],
  ["Camera RAW", "CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2", "Embedded camera preview today; full RAW development in development"],
  ["Video", "MP4, MOV, MKV, WebM (any codec FFmpeg decodes)", "Edited via automatic 720p H.264 proxies"],
  ["Audio", "WAV, MP3, AAC/M4A, FLAC, OGG", "Waveforms generated on upload"],
  ["LUTs", ".cube (1D and 3D)", "Validated on upload"],
];

export default function Docs() {
  return (
    <>
      <PageHeader eyebrow="Documentation" title="FORMA documentation" intro="Developer documentation lives in the repository under docs/. This page summarises what users need day to day." />
      <div className="mx-auto max-w-[900px] space-y-14 px-4 py-14 md:px-6">
        <section id="formats">
          <h2 className="text-h3 text-text">Supported formats</h2>
          <table className="mt-4 w-full text-left text-body-sm">
            <thead><tr className="border-b border-border text-text-secondary"><th className="py-2">Type</th><th>Import</th><th>Notes</th></tr></thead>
            <tbody>{FORMATS.map((r) => <tr key={r[0]} className="border-b border-border align-top">{r.map((c, i) => <td key={i} className="py-2 pr-4">{c}</td>)}</tr>)}</tbody>
          </table>
        </section>
        <section id="shortcuts">
          <h2 className="text-h3 text-text">Keyboard shortcuts</h2>
          <p className="mt-1 text-body-sm text-text-secondary">Mod is ⌘ on macOS and Ctrl on Windows and Linux.</p>
          <dl className="mt-4 grid gap-x-8 gap-y-1 md:grid-cols-2">
            {DEFAULT_SHORTCUTS.map((s) => (
              <div key={s.id} className="flex justify-between border-b border-border py-1.5 text-body-sm">
                <dt className="text-text">{s.label} <span className="text-caption text-text-muted">({s.scope})</span></dt>
                <dd><kbd className="rounded-xs border border-border bg-surface2 px-1.5 font-mono text-caption">{s.keys}</kbd></dd>
              </div>
            ))}
          </dl>
        </section>
        <section id="security">
          <h2 className="text-h3 text-text">Security</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-body-sm text-text">
            <li>Passwords are hashed with Argon2id; sessions use random tokens stored only as hashes.</li>
            <li>Every request is authorised on the server against your workspace role.</li>
            <li>Uploads are verified by file signature, not by the name or type your device reports.</li>
            <li>Media is private by default and served through short-lived signed links.</li>
            <li>AI provider keys stay on the server and are never sent to your device.</li>
          </ul>
        </section>
      </div>
    </>
  );
}
