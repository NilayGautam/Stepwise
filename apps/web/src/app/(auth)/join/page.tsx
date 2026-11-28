import type { Metadata } from "next";
import Link from "next/link";

import { AuthCard } from "@/components/auth/auth-card";
import { JoinForm } from "@/components/rooms/join-form";

export const metadata: Metadata = { title: "Open a lab" };

/** Open one lab on a shared computer with its room code, without signing in. */
export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string }>;
}) {
  const { expired } = await searchParams;
  return (
    <AuthCard
      title="Open a lab on this computer"
      description="Enter your lab's room code and answer your secret question, or approve this computer from your phone. Only that lab opens here, and it closes when you close the browser."
      footer={
        <>
          It's your own computer?{" "}
          <Link href="/sign-in" className="font-semibold text-pen underline hover:text-pen-hover">
            Sign in instead
          </Link>
        </>
      }
    >
      <JoinForm expired={expired === "1"} />
    </AuthCard>
  );
}
