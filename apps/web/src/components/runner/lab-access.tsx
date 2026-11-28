"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Whether this lab is open through a room code on someone's computer (a guest) rather than in
 * its owner's account. Guests see only this lab: no Locker, settings, or room controls.
 */
const LabAccessContext = createContext<{ guest: boolean }>({ guest: false });

export function LabAccessProvider({ guest, children }: { guest: boolean; children: ReactNode }) {
  return <LabAccessContext value={{ guest }}>{children}</LabAccessContext>;
}

export function useLabAccess() {
  return useContext(LabAccessContext);
}
