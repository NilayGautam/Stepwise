"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { formText } from "@/lib/form";

import { FormError } from "./auth-card";
import { GoogleButton } from "./google-button";

export function SignUpForm({ google }: { google: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const email = formText(form, "email");
        if (!token) {
          setError("Hold on a moment while we check you're not a robot, then try again.");
          return;
        }
        setLoading(true);
        setError(null);
        const { error: failure } = await authClient.signUp.email(
          {
            name: formText(form, "name").trim(),
            email,
            password: formText(form, "password"),
            callbackURL: "/locker",
          },
          { headers: { "x-captcha-response": token } },
        );
        setLoading(false);
        if (failure) {
          setError(failure.message ?? "Couldn't create your account. Try again.");
          return;
        }
        router.push(`/check-email?email=${encodeURIComponent(email)}`);
      }}
    >
      {google ? <GoogleButton /> : null}
      <FormError message={error} />
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required maxLength={80} />
      </Field>
      <Field
        label="Email"
        htmlFor="email"
        hint="Use your school email if you like. We'll send a link to confirm it."
      >
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
        />
      </Field>
      <Turnstile onToken={setToken} />
      <Button type="submit" className="w-full" loading={loading}>
        Create account
      </Button>
    </form>
  );
}
