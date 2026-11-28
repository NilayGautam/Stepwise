import type { LabStatus } from "./status";

export type FolderItem = {
  type: "folder";
  id: string;
  name: string;
  parentId: string | null;
  sortKey: string;
  labCount: number;
};

export type LabItem = {
  type: "lab";
  id: string;
  name: string;
  folderId: string | null;
  sortKey: string;
  status: LabStatus;
  title: string | null;
  format: "docx" | "pdf";
  progress: { done: number; total: number; minutesLeft: number | null };
  due: { at: string; remind: boolean } | null;
  updatedAt: string;
};

export type FolderNode = { id: string; name: string; parentId: string | null; sortKey: string };

export type LockerListing = {
  folder: { id: string; name: string } | null;
  breadcrumbs: { id: string; name: string }[];
  folders: FolderItem[];
  labs: LabItem[];
};

export type Allowance = {
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
  hostedAvailable: boolean;
  key: { provider: string; hint: string } | null;
};

export type ItemRef = { type: "lab" | "folder"; id: string };
