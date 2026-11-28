import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-xs border border-line-strong px-1 font-mono text-micro text-ink-muted">
      {children}
    </kbd>
  );
}
