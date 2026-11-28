"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { formText } from "@/lib/form";

import { FormError } from "./auth-card";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(
    token ? null : "This reset link is invalid. Request a new one.",
  );
  const [loading, setLoading] = useState(false);
  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setLoading(true);
        setError(null);
        const { error: failure } = await authClient.resetPassword({
          newPassword: formText(form, "password"),
          token,
        });
        setLoading(false);
        if (failure) {
          setError(failure.message ?? "This link has expired. Request a new one.");
          return;
        }
        toast.success("Password updated. Sign in with your new password.");
        router.push("/sign-in");
      }}
    >
      <FormError message={error} />
      <Field label="New password" htmlFor="password" hint="At least 10 characters.">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          disabled={!token}
        />
      </Field>
      <Button type="submit" className="w-full" loading={loading} disabled={!token}>
        Update password
      </Button>
    </form>
  );
}
