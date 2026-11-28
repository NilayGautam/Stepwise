"use client";

import type { TemplateField } from "@stepwise/schema";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Download,
  FileText,
  History,
  PencilLine,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage, keys } from "@/lib/api";
import { flattenSteps, type LabState, type RenderInfo } from "@/lib/lab-types";
import { cn, formatBytes, timeAgo } from "@/lib/utils";
import { applySpotDecisions, openSpots } from "@/lib/spots";
import { hasValue } from "@/lib/values";

type Issue = { fieldId: string; message: string };

export function FinishView({ initial }: { initial: LabState }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [lab, setLab] = useState(initial);
  const [pdfCopy, setPdfCopy] = useState(false);
  const [working, setWorking] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  const sections = useMemo(
    () => applySpotDecisions(lab.template?.sections ?? [], lab.spots).sections,
    [lab.template, lab.spots],
  );
  const steps = useMemo(() => flattenSteps(sections), [sections]);
  const unsure = useMemo(
    () => openSpots(lab.template?.sections ?? [], lab.spots),
    [lab.template, lab.spots],
  );
  const stepOf = useMemo(() => {
    const map = new Map<string, { id: string; n: number }>();
    for (const s of steps)
      for (const f of s.fields)
        if (!map.has(f.id)) map.set(f.id, { id: s.step.id, n: s.index + 1 });
    return map;
  }, [steps]);
  const fields = useMemo(() => {
    const out: TemplateField[] = [];
    const seen = new Set<string>();
    for (const s of steps)
      for (const f of s.fields)
        if (!seen.has(f.id)) {
          seen.add(f.id);
          out.push(f);
        }
    return out;
  }, [steps]);

  const empty = fields.filter((f) => f.required && !hasValue(lab.values[f.id]?.value));
  const unchecked = fields.filter(
    (f) =>
      !f.spot &&
      f.confidence !== "high" &&
      !lab.values[f.id]?.confirmed &&
      hasValue(lab.values[f.id]?.value),
  );
  const finished = lab.status === "finished";
  const latestVersion = lab.renders[0]?.version;
  const latest = lab.renders.filter((r) => r.version === latestVersion);
  const older = lab.renders.filter((r) => r.version !== latestVersion);
  const labelOf = (id: string) => fields.find((f) => f.id === id)?.label ?? "An answer";

  async function finish() {
    setWorking(true);
    setIssues([]);
    try {
      const result = await api<
        { ok: true; renders: RenderInfo[] } | { ok: false; issues: Issue[] }
      >(`/api/labs/${lab.id}/finish`, { body: { pdfCopy } });
      if (result.ok) {
        setLab((l) => ({ ...l, status: "finished", renders: result.renders }));
        void qc.invalidateQueries({ queryKey: keys.lab(lab.id) });
        void qc.invalidateQueries({ queryKey: ["locker"] });
        toast.success("Your manual is filled in and ready to download.");
      } else {
        setIssues(result.issues);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function reopen() {
    try {
      await api(`/api/labs/${lab.id}/reopen`, { method: "POST", body: {} });
      void qc.invalidateQueries({ queryKey: keys.lab(lab.id) });
      router.push(`/labs/${lab.id}`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href={`/labs/${lab.id}`}>
          <ChevronLeft />
          Back to steps
        </Link>
      </Button>
      <h1 className="mt-4 font-display text-page leading-none">
        {finished ? "Ready to hand in" : "Finish your lab"}
      </h1>
      <p className="mt-3 text-lead leading-relaxed text-ink-muted">
        {finished
          ? "Your answers are written into the original manual. Download it and submit it the way your course asks."
          : "Stepwise writes each answer into your original manual, then checks that every one landed in the right place."}
      </p>

      {finished ? (
        <section className="mt-8 border-t-2 border-ink bg-surface pt-5">
          <div className="flex items-center gap-2 text-pen">
            <CheckCircle2 className="size-5" />
            <p className="text-body font-semibold">
              Version {latestVersion} · every answer verified
            </p>
          </div>
          <div className="mt-4 grid gap-2.5">
            {latest.map((r) => (
              <DownloadRow key={r.id} render={r} primary />
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <p className="min-w-0 flex-1 text-caption text-ink-muted">Need to change something?</p>
            <Button variant="secondary" size="sm" onClick={() => void reopen()}>
              <PencilLine />
              Reopen to edit
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section className="mt-8 grid gap-3">
            <ChecklistRow
              ok={empty.length === 0}
              title={
                empty.length === 0
                  ? "Every answer is filled in"
                  : `${empty.length} answer${empty.length === 1 ? " is" : "s are"} empty`
              }
              detail={
                empty.length
                  ? "Empty answers are left blank in the manual. You can still finish."
                  : undefined
              }
              items={empty
                .slice(0, 8)
                .map((f) => ({ id: f.id, label: f.label, step: stepOf.get(f.id) }))}
              labId={lab.id}
            />
            {unsure.length ? (
              <ChecklistRow
                ok={false}
                title={`${unsure.length} space${unsure.length === 1 ? "" : "s"} Stepwise asked about`}
                detail="Stepwise wasn't sure what these spaces in the manual are. Answer “What is this?” on their steps, or finish anyway."
                items={unsure.map((f) => ({ id: f.id, label: f.label, step: stepOf.get(f.id) }))}
                labId={lab.id}
              />
            ) : null}
            {unchecked.length ? (
              <ChecklistRow
                ok={false}
                title={`${unchecked.length} answer${unchecked.length === 1 ? "" : "s"} to double-check`}
                detail="Stepwise wasn't fully sure where these go. Take a quick look before finishing."
                items={unchecked.map((f) => ({ id: f.id, label: f.label, step: stepOf.get(f.id) }))}
                labId={lab.id}
              />
            ) : null}
          </section>

          {issues.length ? (
            <section
              role="alert"
              className="mt-6 rounded-sm border border-danger/40 bg-danger-soft p-5"
            >
              <p className="flex items-center gap-2 text-body font-semibold text-danger">
                <AlertTriangle className="size-5" />
                Some answers couldn't be placed
              </p>
              <ul className="mt-3 grid gap-2">
                {issues.map((issue, i) => {
                  const step = stepOf.get(issue.fieldId);
                  return (
                    <li
                      key={i}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">
                          {issue.fieldId ? labelOf(issue.fieldId) : "Your manual"}:
                        </span>{" "}
                        {issue.message}
                      </span>
                      {step ? (
                        <Link
                          href={`/labs/${lab.id}?step=${step.id}`}
                          className="text-caption font-semibold text-pen underline hover:text-pen-hover"
                        >
                          Fix in step {step.n}
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-caption text-ink-muted">
                Nothing was saved. Fix these and finish again; no file is ever offered unless every
                answer checks out.
              </p>
            </section>
          ) : null}

          <section className="mt-6 rounded-sm border border-line bg-surface p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-sm bg-surface-sunken text-ink-muted">
                <FileText className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-body font-medium">{lab.document.fileName}</p>
                <p className="text-caption text-ink-faint">
                  Same file name, same formatting, your answers added.
                </p>
              </div>
            </div>
            {lab.document.format === "docx" ? (
              <label className="mt-5 flex cursor-pointer items-center gap-3 text-small">
                <Checkbox checked={pdfCopy} onCheckedChange={(v) => setPdfCopy(v === true)} />
                Also make a PDF copy
              </label>
            ) : null}
            <Button
              size="lg"
              className="mt-6 w-full"
              onClick={() => void finish()}
              disabled={working}
            >
              {working ? (
                <>
                  <Spinner />
                  Writing and checking your answers…
                </>
              ) : (
                <>
                  Finish and create file
                  <ArrowRight />
                </>
              )}
            </Button>
          </section>
        </>
      )}

      {older.length ? (
        <section className="mt-10">
          <h2 className="mb-3 flex items-center gap-2 text-caption font-medium text-ink-muted">
            <History className="size-4" /> Earlier versions
          </h2>
          <div className="grid gap-2">
            {older.map((r) => (
              <DownloadRow key={r.id} render={r} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function DownloadRow({ render, primary }: { render: RenderInfo; primary?: boolean }) {
  return (
    <a
      href={`/api/renders/${render.id}/download`}
      className={cn(
        "flex items-center gap-3 rounded-sm border p-3.5 transition-colors",
        primary
          ? "border-line-strong hover:border-ink hover:bg-surface-sunken"
          : "border-line bg-surface hover:border-line-strong",
      )}
    >
      <span className="grid size-9 place-items-center rounded-sm bg-surface font-mono text-micro font-semibold uppercase text-ink-muted ring-1 ring-line">
        {render.format}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium">{render.fileName}</span>
        <span className="block text-caption text-ink-faint">
          Version {render.version} · {formatBytes(render.sizeBytes)} · {timeAgo(render.createdAt)}
        </span>
      </span>
      <Download className="size-4 text-ink-muted" />
    </a>
  );
}

function ChecklistRow({
  ok,
  title,
  detail,
  items,
  labId,
}: {
  ok: boolean;
  title: string;
  detail?: string;
  items: { id: string; label: string; step?: { id: string; n: number } }[];
  labId: string;
}) {
  return (
    <div
      className={cn(
        "rounded-sm border p-4",
        ok ? "border-pen/40 bg-pen-soft" : "border-pink bg-pink-soft",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-2 text-small font-semibold",
          ok ? "text-pen" : "text-warning",
        )}
      >
        {ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
        {title}
      </p>
      {detail ? <p className="mt-1 pl-6 text-caption text-ink-muted">{detail}</p> : null}
      {items.length ? (
        <ul className="mt-2.5 grid gap-1 pl-6">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 text-caption">
              <span className="min-w-0 flex-1 truncate text-ink">{item.label}</span>
              {item.step ? (
                <Link
                  href={`/labs/${labId}?step=${item.step.id}`}
                  className="shrink-0 font-semibold text-pen underline hover:text-pen-hover"
                >
                  Step {item.step.n}
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
