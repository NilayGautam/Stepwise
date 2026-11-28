import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { currentSession } from "@/server/auth";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage() {
  if (await currentSession()) redirect("/locker");
  return (
    <AuthCard
      title="Open your Lab Locker"
      description="Your first 3 labs every month are free."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/sign-in" className="font-semibold text-pen underline hover:text-pen-hover">
            Sign in
          </Link>
        </>
      }
    >
      <SignUpForm google={Boolean(env().GOOGLE_CLIENT_ID)} />
    </AuthCard>
  );
}
