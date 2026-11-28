import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { SignInForm } from "@/components/auth/sign-in-form";
import { currentSession } from "@/server/auth";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  if (await currentSession()) redirect("/locker");
  return (
    <AuthCard
      title="Welcome back"
      description="Pick up your labs where you left off."
      footer={
        <>
          New to Stepwise?{" "}
          <Link href="/sign-up" className="font-semibold text-pen underline hover:text-pen-hover">
            Create an account
          </Link>
          <span className="mt-2 block">
            On a lab computer?{" "}
            <Link href="/join" className="font-semibold text-pen underline hover:text-pen-hover">
              Open a lab with a room code
            </Link>
          </span>
        </>
      }
    >
      <SignInForm google={Boolean(env().GOOGLE_CLIENT_ID)} />
    </AuthCard>
  );
}
