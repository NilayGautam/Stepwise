"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { NewLabDialog } from "@/components/locker/new-lab-dialog";

type NewLabRequest = { folderId: string | null; resumeLabId?: string };

const Context = createContext<{ open: (request: NewLabRequest) => void } | null>(null);

export function NewLabProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<NewLabRequest | null>(null);
  const value = useMemo(() => ({ open: (r: NewLabRequest) => setRequest(r) }), []);
  return (
    <Context.Provider value={value}>
      {children}
      <NewLabDialog
        request={request}
        onOpenChange={(open) => {
          if (!open) setRequest(null);
        }}
      />
    </Context.Provider>
  );
}

export function useNewLab() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("useNewLab must be used inside NewLabProvider");
  return ctx;
}
