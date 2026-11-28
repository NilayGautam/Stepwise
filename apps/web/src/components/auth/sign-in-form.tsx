"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { formText } from "@/lib/form";

import { FormError } from "./auth-card";
import { GoogleButton } from "./google-button";

export function SignInForm({ google }: { google: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setLoading(true);
        setError(null);
        const { error: failure } = await authClient.signIn.email({
          email: formText(form, "email"),
          password: formText(form, "password"),
        });
        if (failure) {
          setLoading(false);
          if (failure.status === 403) {
            router.push(`/check-email?email=${encodeURIComponent(formText(form, "email"))}`);
            return;
          }
          setError(failure.message ?? "Couldn't sign you in. Check your email and password.");
          return;
        }
        router.replace("/locker");
        router.refresh();
      }}
    >
      {google ? <GoogleButton /> : null}
      <FormError message={error} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field
        label={
          <span className="flex w-full items-center justify-between">
            Password
            <Link href="/forgot-password" className="font-normal text-ink-muted hover:text-ink">
              Forgot?
            </Link>
          </span>
        }
        htmlFor="password"
      >
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </Field>
      <Button type="submit" className="w-full" loading={loading}>
        Sign in
      </Button>
    </form>
  );
}
