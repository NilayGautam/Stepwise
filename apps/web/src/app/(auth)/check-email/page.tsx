import { MailCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AuthCard } from "@/components/auth/auth-card";
import { ResendVerification } from "@/components/auth/resend-verification";

export const metadata: Metadata = { title: "Check your email" };

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email = "" } = await searchParams;
  return (
    <AuthCard
      title="Check your email"
      footer={
        <Link href="/sign-in" className="font-semibold text-pen underline hover:text-pen-hover">
          Back to sign in
        </Link>
      }
    >
      <div className="grid gap-5">
        <span className="grid size-11 place-items-center rounded-sm bg-surface-sunken text-ink">
          <MailCheck className="size-5" />
        </span>
        <p className="text-body leading-relaxed text-ink-muted">
          We sent a confirmation link to{" "}
          <span className="font-medium text-ink">{email || "your email"}</span>. Open it on this
          device to finish setting up your Lab Locker.
        </p>
        <ResendVerification email={email} />
      </div>
    </AuthCard>
  );
}
