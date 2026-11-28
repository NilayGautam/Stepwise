"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText, Folder, Search as SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { Kbd } from "@/components/ui/kbd";
import { api, keys } from "@/lib/api";
import type { LabItem } from "@/lib/locker-types";
import { STATUS_LABEL } from "@/lib/status";
import { cn } from "@/lib/utils";

type Results = { folders: { id: string; name: string }[]; labs: LabItem[] };

export function Search() {
  const router = useRouter();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const modifier = useSyncExternalStore(
    () => () => undefined,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"),
    () => "⌘",
  );

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 150);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { data } = useQuery({
    queryKey: keys.search(debounced),
    queryFn: () => api<Results>(`/api/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length > 0,
  });

  const items = [
    ...(data?.labs ?? []).map((l) => ({
      key: `lab:${l.id}`,
      href: `/labs/${l.id}` as Route,
      icon: FileText,
      label: l.name,
      meta: STATUS_LABEL[l.status],
    })),
    ...(data?.folders ?? []).map((f) => ({
      key: `folder:${f.id}`,
      href: `/locker/${f.id}` as Route,
      icon: Folder,
      label: f.name,
      meta: "Folder",
    })),
  ];

  function go(href: Route) {
    setOpen(false);
    setQ("");
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    router.push(href);
  }

  return (
    <div className="relative w-full max-w-md">
      <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setIndex(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setIndex((i) => Math.min(i + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && items[index]) {
            e.preventDefault();
            go(items[index].href);
          } else if (e.key === "Escape") {
            setOpen(false);
            input.current?.blur();
          }
        }}
        placeholder="Search labs and folders"
        aria-label="Search labs and folders"
        role="combobox"
        aria-expanded={open && debounced.length > 0}
        aria-controls={listId}
        className="h-9 w-full rounded-sm border border-line-strong bg-surface pl-9 pr-12 text-small transition-colors placeholder:text-ink-faint hover:border-line-strong focus-visible:border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pen/25"
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 gap-0.5 sm:flex">
        <Kbd>{modifier}</Kbd>
        <Kbd>K</Kbd>
      </span>
      {open && debounced ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-sm border border-ink bg-surface-raised p-1 animate-pop-in"
        >
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-small text-ink-muted">
              {data ? `Nothing matches "${debounced}".` : "Searching…"}
            </p>
          ) : (
            items.map((item, i) => (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setIndex(i)}
                onClick={() => go(item.href)}
                className={cn(
                  "flex h-10 w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-small",
                  i === index && "bg-surface-sunken",
                )}
              >
                <item.icon className="size-4 text-ink-muted" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="text-caption text-ink-faint">{item.meta}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
