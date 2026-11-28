"use client";

import { RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";

/**
 * Replays the highlighter strokes inside it by remounting them, which restarts their CSS
 * animations. Under reduced motion the strokes are simply already drawn.
 */
export function Replay({ children }: { children: ReactNode }) {
  const [run, setRun] = useState(0);
  return (
    <div className="relative">
      <div key={run}>{children}</div>
      <button
        type="button"
        onClick={() => setRun((n) => n + 1)}
        className="mt-6 inline-flex h-10 items-center gap-2 text-caption font-semibold text-ink-muted transition-colors hover:text-ink lg:ml-6"
      >
        <RotateCcw className="size-4" />
        Highlight it again
      </button>
    </div>
  );
}
