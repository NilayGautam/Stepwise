"use client";

import { Menu, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import type { Allowance } from "@/lib/locker-types";
import { cn } from "@/lib/utils";

import { AllowanceMeter } from "./allowance-meter";
import { useCurrentFolderId } from "./current-folder";
import { FolderTree } from "./folder-tree";
import { LockerDnd } from "./locker-dnd";
import { NewLabProvider, useNewLab } from "./new-lab-context";
import { Search } from "./search";
import { UserMenu } from "./user-menu";

type User = { name: string; email: string };

function Sidebar({
  user,
  allowance,
  onNavigate,
}: {
  user: User;
  allowance: Allowance;
  onNavigate?: () => void;
}) {
  const newLab = useNewLab();
  const folderId = useCurrentFolderId();
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col gap-5 p-4">
      <Link href="/locker" onClick={onNavigate} className="px-1.5 pt-1" aria-label="Lab Locker">
        <Logo />
      </Link>
      <Button
        className="w-full justify-start"
        onClick={() => {
          onNavigate?.();
          newLab.open({ folderId });
        }}
      >
        <Plus />
        New lab
      </Button>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <FolderTree onNavigate={onNavigate} />
        <Link
          href="/trash"
          onClick={onNavigate}
          className={cn(
            "mt-1 flex h-8 items-center gap-2 rounded-sm pl-2 text-caption transition-colors hover:bg-surface-sunken",
            pathname === "/trash" ? "bg-surface-sunken font-medium text-ink" : "text-ink-muted",
          )}
        >
          <Trash2 className="size-4" />
          Trash
        </Link>
      </div>
      <AllowanceMeter initial={allowance} />
      <UserMenu user={user} />
    </div>
  );
}

export function AppShell({
  user,
  allowance,
  children,
}: {
  user: User;
  allowance: Allowance;
  children: ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  const focusMode = pathname.startsWith("/labs/");

  return (
    <NewLabProvider>
      <LockerDnd>
        <div className="flex min-h-dvh">
          <aside
            className={cn(
              "sticky top-0 hidden h-dvh w-[264px] shrink-0 border-r border-line bg-paper",
              !focusMode && "lg:block",
            )}
          >
            <Sidebar user={user} allowance={allowance} />
          </aside>

          {drawer ? (
            <div
              className="fixed inset-0 z-50 lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
            >
              <button
                type="button"
                aria-label="Close menu"
                className="absolute inset-0 bg-scrim animate-fade-in"
                onClick={() => setDrawer(false)}
              />
              <div className="absolute inset-y-0 left-0 w-[284px] border-r border-ink bg-paper animate-slide-up">
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawer(false)}
                  className="absolute right-3 top-4 grid size-8 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken"
                >
                  <X className="size-4" />
                </button>
                <Sidebar user={user} allowance={allowance} onNavigate={() => setDrawer(false)} />
              </div>
            </div>
          ) : null}

          <div className="flex min-w-0 flex-1 flex-col">
            {focusMode ? null : (
              <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink bg-paper px-4 sm:px-6">
                <Button
                  variant="ghost"
                  size="icon"
                  className="lg:hidden"
                  aria-label="Open menu"
                  onClick={() => setDrawer(true)}
                >
                  <Menu />
                </Button>
                <Search />
              </header>
            )}
            <main className="min-w-0 flex-1">{children}</main>
          </div>
        </div>
      </LockerDnd>
    </NewLabProvider>
  );
}
