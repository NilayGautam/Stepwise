"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ResendVerification({ email }: { email: string }) {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant="secondary"
      className="w-full"
      loading={loading}
      disabled={!email}
      onClick={async () => {
        setLoading(true);
        const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/locker" });
        setLoading(false);
        if (error) toast.error(error.message ?? "Couldn't send the email. Try again in a minute.");
        else toast.success("Sent. Check your inbox.");
      }}
    >
      Send the link again
    </Button>
  );
}
