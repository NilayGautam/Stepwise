"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "sonner";

import { followSystemTheme } from "@/components/shell/theme";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiRequestError } from "@/lib/api";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            refetchOnWindowFocus: true,
            retry: (count, error) =>
              !(error instanceof ApiRequestError && error.status < 500) && count < 2,
          },
        },
      }),
  );
  useEffect(followSystemTheme, []);
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={300}>
        {children}
        <Toaster
          position="bottom-center"
          toastOptions={{
            classNames: {
              toast: "!rounded-sm !border !border-line !bg-surface-raised !text-ink !font-sans",
              description: "!text-ink-muted",
              actionButton: "!bg-hl !text-hl-ink",
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
