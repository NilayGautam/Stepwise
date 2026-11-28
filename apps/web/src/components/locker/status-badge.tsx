import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Loader2,
  PlayCircle,
  Sparkles,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, type LabStatus } from "@/lib/status";

const tone = {
  needs_start: "neutral",
  processing: "neutral",
  ready: "neutral",
  in_progress: "neutral",
  finished: "success",
  failed: "danger",
} as const;

const icon = {
  needs_start: CircleDashed,
  processing: Loader2,
  ready: Sparkles,
  in_progress: PlayCircle,
  finished: CheckCircle2,
  failed: AlertTriangle,
};

export function StatusBadge({ status }: { status: LabStatus }) {
  const Icon = icon[status];
  return (
    <Badge tone={tone[status]}>
      <Icon className={status === "processing" ? "animate-spin" : undefined} />
      {STATUS_LABEL[status]}
    </Badge>
  );
}
