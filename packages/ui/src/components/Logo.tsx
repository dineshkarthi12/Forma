import { brand } from "@forma/design-system";
import { useId } from "react";
import { cn } from "../cn";

/** The FORMA F-mark (two ribbons) — vector, so it stays crisp at every size. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox={brand.mark.viewBox} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`fu${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={brand.mark.gradientFrom} />
          <stop offset="100%" stopColor={brand.mark.gradientTo} />
        </linearGradient>
        <linearGradient id={`fl${id}`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={brand.mark.gradientFrom} />
          <stop offset="100%" stopColor="#087F75" />
        </linearGradient>
      </defs>
      <path d={brand.mark.upper} fill={`url(#fu${id})`} />
      <path d={brand.mark.lower} fill={`url(#fl${id})`} />
    </svg>
  );
}

export function Logo({ size = 28, showDescriptor = false, className }: { size?: number; showDescriptor?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)} aria-label={`${brand.name} ${brand.descriptor}`}>
      <LogoMark size={size} />
      <span className="flex flex-col leading-none">
        <span className="font-bold tracking-[0.04em] text-text" style={{ fontSize: size * 0.68 }}>
          {brand.name}
        </span>
        {showDescriptor && <span className="mt-1 text-caption uppercase tracking-[0.18em] text-text-secondary">{brand.descriptor}</span>}
      </span>
    </span>
  );
}
