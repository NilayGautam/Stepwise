import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A photocopied manual page: white stock, toner-gray Times text, and the hard black band a copier
 * leaves along a bound book's gutter. Purely illustrative; the real content reads in the steps.
 */
export function CopiedPage({
  children,
  className,
  tilt = -1.5,
}: {
  children: ReactNode;
  className?: string;
  tilt?: number;
}) {
  return (
    <div
      className={cn(
        "relative border border-line-strong bg-white text-[#8a8a87] [--hl-ink:#141414]",
        className,
      )}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-3 bg-gutter sm:w-5" />
      <div className="pl-7 pr-6 py-7 font-manual text-small leading-[1.6] sm:pl-12 sm:pr-10 sm:py-10 sm:text-body">
        {children}
      </div>
    </div>
  );
}

/** A highlighter stroke that draws itself in, in reading order. */
export function Stroke({
  children,
  order,
  pink = false,
}: {
  children: ReactNode;
  order: number;
  pink?: boolean;
}) {
  return (
    <mark
      className={cn(
        "hl-draw animate-[stroke_700ms_var(--ease-out-expo)_both]",
        pink && "[--hl:var(--pink)]",
      )}
      style={{ animationDelay: `${500 + order * 380}ms` }}
    >
      {children}
    </mark>
  );
}

/** A manual blank, optionally with the student's answer written on it in ballpoint blue. */
export function Blank({ answer, width = "6em" }: { answer?: string; width?: string }) {
  return (
    <span
      className="inline-block border-b border-[#8a8a87] text-center align-baseline leading-tight"
      style={{ minWidth: width }}
    >
      {answer ? (
        <span className="font-sans text-[0.95em] font-medium text-[#1f3fcf]">{answer}</span>
      ) : (
        " "
      )}
    </span>
  );
}
