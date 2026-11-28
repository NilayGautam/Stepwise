import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center px-5 sm:px-8">
        <Link href="/" aria-label="Stepwise home">
          <Logo />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-8 sm:items-center sm:pt-0">
        <div className="w-full max-w-[400px] animate-slide-up">{children}</div>
      </main>
    </div>
  );
}
