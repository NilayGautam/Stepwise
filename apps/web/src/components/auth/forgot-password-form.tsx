"use client";

import { useState } from "react";

import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { formText } from "@/lib/form";

import { FormError } from "./auth-card";

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  if (sent) {
    return (
      <p className="text-body leading-relaxed text-ink-muted">
        If an account exists for that email, a reset link is on its way. It expires in 1 hour.
      </p>
    );
  }
  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!token) {
          setError("Hold on a moment while we check you're not a robot, then try again.");
          return;
        }
        const form = new FormData(event.currentTarget);
        setLoading(true);
        setError(null);
        const { error: failure } = await authClient.requestPasswordReset(
          { email: formText(form, "email"), redirectTo: "/reset-password" },
          { headers: { "x-captcha-response": token } },
        );
        setLoading(false);
        if (failure) setError(failure.message ?? "Couldn't send the email. Try again.");
        else setSent(true);
      }}
    >
      <FormError message={error} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Turnstile onToken={setToken} />
      <Button type="submit" className="w-full" loading={loading}>
        Send reset link
      </Button>
    </form>
  );
}
