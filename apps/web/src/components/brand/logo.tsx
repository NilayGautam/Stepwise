import { cn } from "@/lib/utils";

/** The Stepwise mark: a copied page of gray lines with the one that matters highlighted. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={cn("size-7 shrink-0", className)} aria-hidden="true">
      <rect
        x="0.75"
        y="0.75"
        width="26.5"
        height="26.5"
        className="fill-paper stroke-ink"
        strokeWidth="1.5"
      />
      <rect x="5" y="6" width="18" height="2" className="fill-toner" />
      <rect x="3.5" y="11" width="21" height="6" rx="1" className="fill-hl" />
      <rect x="5" y="13" width="16" height="2" className="fill-hl-ink" />
      <rect x="5" y="20" width="12" height="2" className="fill-toner" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-lead leading-none text-ink">Stepwise</span>
    </span>
  );
}
