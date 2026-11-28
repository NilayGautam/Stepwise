"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-page leading-none">Something went wrong</h1>
        <p className="mt-3 text-body text-ink-muted">
          Your work is saved. Try again, and if it keeps happening, come back in a few minutes.
        </p>
        <Button className="mt-6" onClick={reset}>
          Try again
        </Button>
      </div>
    </div>
  );
}
