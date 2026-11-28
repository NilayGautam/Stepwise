export type LabStatus =
  | "needs_start" // uploaded; the student has not chosen how to process it yet
  | "processing"
  | "ready"
  | "in_progress"
  | "finished"
  | "failed";

export function labStatus(input: {
  templateStatus: "processing" | "ready" | "failed" | null;
  startedAt: Date | string | null;
  finishedAt: Date | string | null;
}): LabStatus {
  if (input.templateStatus === null) return "needs_start";
  if (input.templateStatus === "failed") return "failed";
  if (input.finishedAt) return "finished";
  if (input.templateStatus === "processing") return "processing";
  return input.startedAt ? "in_progress" : "ready";
}

export const STATUS_LABEL: Record<LabStatus, string> = {
  needs_start: "Not started",
  processing: "Preparing",
  ready: "Ready",
  in_progress: "In progress",
  finished: "Finished",
  failed: "Needs attention",
};
