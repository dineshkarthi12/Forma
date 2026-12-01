/** Illustrated landscape used in product previews (vector, no stock imagery). */
export function Landscape({ className, tone = "dawn" }: { className?: string; tone?: "dawn" | "dusk" | "mist" }) {
  const sky = tone === "dawn" ? ["#F2C48D", "#E99A72", "#7FA7C4"] : tone === "dusk" ? ["#2E4A62", "#C56E52", "#F0B37A"] : ["#DDE7EA", "#B9CDD3", "#90AEB8"];
  const id = `sky-${tone}`;
  return (
    <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={sky[0]} /><stop offset="0.45" stopColor={sky[1]} /><stop offset="1" stopColor={sky[2]} />
        </linearGradient>
      </defs>
      <rect width="400" height="240" fill={`url(#${id})`} />
      <circle cx="300" cy="150" r="22" fill="#FFE7C2" opacity="0.85" />
      <path d="M0 175 L70 95 L105 130 L160 55 L215 120 L250 92 L320 160 L360 125 L400 150 V240 H0Z" fill="#4E6A7D" />
      <path d="M160 55 L178 78 L170 80 L160 70 L150 82 L144 76Z" fill="#F4F6F7" />
      <path d="M0 200 L60 150 L120 185 L190 140 L260 190 L330 150 L400 185 V240 H0Z" fill="#2F4B58" />
      <path d="M0 240 V215 Q100 195 200 212 T400 205 V240Z" fill="#1E3138" />
    </svg>
  );
}

/** Stylised FORMA Photo window for marketing pages (illustration, not a screenshot). */
export function ProductWindow({ className }: { className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-border bg-surface shadow-lg ${className ?? ""}`} role="img" aria-label="Illustration of the FORMA Photo workspace">
      <div className="flex h-8 items-center gap-1.5 border-b border-border px-3">
        {["#E2E8E6", "#E2E8E6", "#E2E8E6"].map((c, i) => <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />)}
        <span className="ml-3 text-caption font-semibold text-text-secondary">FORMA Photo</span>
      </div>
      <div className="grid grid-cols-[1fr_150px]">
        <div className="bg-canvas p-4"><Landscape className="aspect-[5/3] w-full rounded-sm shadow-md" /></div>
        <div className="space-y-2.5 border-l border-border p-3">
          <svg viewBox="0 0 120 40" className="w-full" aria-hidden="true">
            <path d="M0 40 C15 38 20 10 35 14 S55 34 70 20 S95 4 120 30 V40Z" fill="#20BFA5" opacity="0.35" />
            <path d="M0 40 C20 36 30 22 45 26 S75 12 90 16 S110 30 120 34 V40Z" fill="#073F3B" opacity="0.25" />
          </svg>
          {["Exposure", "Contrast", "Highlights", "Shadows", "Vibrance"].map((l, i) => (
            <div key={l}>
              <div className="flex justify-between text-[9px] text-text-secondary"><span>{l}</span><span>{["+0.35", "+12", "−40", "+28", "+15"][i]}</span></div>
              <div className="relative mt-1 h-[3px] rounded-full bg-border"><div className="absolute h-[3px] rounded-full bg-brand2" style={{ left: "50%", width: `${[8, 6, 20, 14, 8][i]}%`, ...(i === 2 ? { left: "30%" } : {}) }} /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
