"use client";

import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { api, keys } from "@/lib/api";
import type { Allowance } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

const month = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

export function AllowanceMeter({ initial }: { initial?: Allowance }) {
  const { data } = useQuery({
    queryKey: keys.allowance,
    queryFn: () => api<Allowance>("/api/me/allowance"),
    initialData: initial,
  });
  if (!data) return <Skeleton className="h-[92px] w-full rounded-sm" />;
  // With their own key a student isn't limited by free labs, and the key itself lives in
  // Settings: nothing here is worth the space.
  if (data.key) return null;
  return (
    <div className="rounded-sm border border-line bg-surface p-3.5">
      <div className="flex items-baseline justify-between">
        <p className="text-caption font-medium text-ink">Free labs</p>
        <p className="font-mono text-caption text-ink-muted tabular">
          {data.remaining} of {data.limit} left
        </p>
      </div>
      <div className="mt-2.5 flex gap-1" aria-hidden="true">
        {Array.from({ length: data.limit }, (_, i) => (
          <span
            key={i}
            className={cn("h-1.5 flex-1 rounded-full", i < data.used ? "bg-line" : "bg-ink")}
          />
        ))}
      </div>
      <p className="mt-2.5 text-caption text-ink-faint">
        Resets {month.format(new Date(data.resetsAt))}
      </p>
      <Link
        href="/settings"
        className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2.5 text-caption text-ink-muted transition-colors hover:text-ink"
      >
        <KeyRound className="size-3.5" />
        Add your own API key
      </Link>
    </div>
  );
}
