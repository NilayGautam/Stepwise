import { cn } from "@/lib/utils";

/**
 * Progress as a highlighter stroke: the share done is marked in yellow over a toner rule, and a
 * finished run turns into a ballpoint-blue line.
 */
export function Progress({
  value,
  max = 100,
  className,
  tone = "primary",
  label,
}: {
  value: number;
  max?: number;
  className?: string;
  tone?: "primary" | "success";
  label?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
      className={cn("relative h-2 w-full overflow-hidden bg-surface-sunken", className)}
    >
      <div
        className={cn(
          "h-full transition-[width] duration-500 ease-out-expo",
          tone === "success" ? "bg-pen" : "bg-hl",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
