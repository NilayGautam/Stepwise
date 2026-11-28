import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <Logo className="justify-center" />
        <h1 className="mt-10 font-display text-page leading-none">Not here</h1>
        <p className="mt-3 text-body text-ink-muted">
          That page doesn't exist, or it belongs to someone else.
        </p>
        <Button asChild className="mt-6">
          <Link href="/locker">Go to your Lab Locker</Link>
        </Button>
      </div>
    </div>
  );
}
