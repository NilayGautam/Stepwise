"use client";

import { Laptop, LogOut, MonitorSmartphone, Moon, Settings, Sun, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  forgetThisComputer,
  hasUnsentWork,
  UNSENT_MESSAGE,
} from "@/components/runner/offline-cache";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

import { applyTheme, readTheme, type ThemeChoice } from "./theme";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function UserMenu({ user }: { user: { name: string; email: string } }) {
  const router = useRouter();
  // The theme picker renders only inside the open menu (client-only), so reading storage here
  // can't cause a hydration mismatch.
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex w-full items-center gap-2.5 rounded-sm p-1.5 text-left transition-colors hover:bg-surface-sunken"
        aria-label="Account menu"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-caption font-bold text-paper">
          {initials(user.name) || "?"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-caption font-medium text-ink">{user.name}</span>
          <span className="block truncate text-caption text-ink-faint">{user.email}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-60">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1">
          {(
            [
              ["system", Laptop, "System"],
              ["light", Sun, "Light"],
              ["dark", Moon, "Dark"],
            ] as const
          ).map(([value, Icon, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                applyTheme(value);
                setTheme(value);
              }}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-sm text-caption transition-colors",
                theme === value
                  ? "bg-surface-sunken font-semibold text-ink"
                  : "text-ink-muted hover:bg-surface-sunken",
              )}
              aria-pressed={theme === value}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/approve">
            <MonitorSmartphone />
            Approve a computer
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/trash">
            <Trash2 />
            Trash
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            if (hasUnsentWork()) {
              toast.error(UNSENT_MESSAGE);
              return;
            }
            await forgetThisComputer();
            await authClient.signOut();
            router.replace("/");
            router.refresh();
          }}
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
