"use client";

import type { TemplateField } from "@stepwise/schema";
import {
  AlertTriangle,
  Calculator,
  Camera,
  Check,
  ImagePlus,
  PenLine,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { DrawingPad } from "@/components/drawing/drawing-pad";
import { usePhoneCamera } from "@/components/phone/phone-camera";
import { SpotMenu, SpotQuestion } from "@/components/spots/what-is-this";
import { Button } from "@/components/ui/button";
import { blankClass, Input, Textarea } from "@/components/ui/input";
import { outlierMessage, outliers, type Outlier } from "@/lib/sanity";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api";
import { prepareImage, uploadImage } from "@/lib/image-upload";
import type { FormulaEnv } from "@/lib/formula";
import { describeFormula } from "@/lib/describe-formula";
import { cn } from "@/lib/utils";
import { MAX_EXTRA_ROWS, NUMBER, tableGrowth, validateValue } from "@/lib/values";

import { calculate } from "./calc";
import type { LabRunner } from "./use-lab";

type Props = {
  field: TemplateField;
  runner: LabRunner;
  env: FormulaEnv;
  labelFor: (id: string) => string;
  fieldsById: Map<string, TemplateField>;
};

function friendly(message: string, labelFor: (id: string) => string): string {
  return message.replace(/\bs\d+_[a-z0-9_]+/g, (id) => `"${labelFor(id)}"`);
}

export function FieldInput(props: Props) {
  const { field, runner } = props;
  const id = useId();
  const stored = runner.values[field.id];
  const lowConfidence = field.confidence === "low" || field.confidence === "medium";
  // An unsure space Stepwise can show the student: asked as "What is this?" until answered.
  const asking = Boolean(field.spot) && !runner.spots[field.id];

  return (
    <div className="grid gap-2.5" data-field={field.id}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-lead font-semibold text-ink">
          {field.label}
          {!field.required ? (
            <span className="ml-1.5 text-caption font-normal text-ink-faint">optional</span>
          ) : null}
        </label>
        <span className="flex items-center gap-2">
          {stored?.calculated ? (
            <span className="flex items-center gap-1 text-caption text-ink-faint">
              <Calculator className="size-3" /> calculated
            </span>
          ) : null}
          <SpotMenu field={field} runner={runner} />
        </span>
      </div>
      {field.help ? <p className="-mt-1 text-caption text-ink-muted">{field.help}</p> : null}
      {asking ? (
        <SpotQuestion field={field} runner={runner} />
      ) : !field.spot && lowConfidence && !stored?.confirmed ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border border-pink bg-pink-soft px-3 py-2.5 text-caption text-ink">
          <AlertTriangle className="size-4 shrink-0 text-pink-ink" />
          <span className="min-w-0 flex-1 basis-56 leading-snug">
            {field.confidence_note ?? "Check that this is the right place for your answer."}
          </span>
          {runner.readOnly ? null : (
            <Button
              size="sm"
              variant="secondary"
              className="h-7"
              onClick={() => void runner.confirm(field.id, true)}
            >
              <Check />
              Looks right
            </Button>
          )}
        </div>
      ) : null}
      <Control {...props} inputId={id} />
    </div>
  );
}

function Control(props: Props & { inputId: string }) {
  switch (props.field.type) {
    case "text":
      return <TextControl {...props} />;
    case "number":
      return <NumberControl {...props} />;
    case "date":
      return <DateControl {...props} />;
    case "initials":
      return <TextControl {...props} short />;
    case "choice":
      return <ChoiceControl {...props} />;
    case "table":
      return <TableControl {...props} />;
    case "image":
      return <ImageControl {...props} />;
  }
}

function useTextValue(runner: LabRunner, field: TemplateField) {
  const stored = runner.values[field.id]?.value;
  return typeof stored === "string" ? stored : "";
}

function TextControl({
  field,
  runner,
  inputId,
  short,
}: Props & { inputId: string; short?: boolean }) {
  const value = useTextValue(runner, field);
  const [error, setError] = useState<string | null>(null);
  const onChange = (next: string) => {
    const result = validateValue(field, next);
    setError(result.ok ? null : result.message);
    runner.setValue(field.id, next.trim() ? next : null);
  };
  if (field.multiline) {
    return (
      <>
        <Textarea
          id={inputId}
          value={value}
          disabled={runner.readOnly}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Your answer, in your own words"
          className={cn(blankClass, "min-h-28 resize-y border-[1.5px] px-3 py-2.5 leading-relaxed")}
          aria-invalid={Boolean(error)}
        />
        <FieldError message={error} />
      </>
    );
  }
  return (
    <>
      <Input
        id={inputId}
        value={value}
        disabled={runner.readOnly}
        onChange={(e) => onChange(short ? e.target.value.toUpperCase() : e.target.value)}
        className={cn(blankClass, "h-11", short && "max-w-32 font-mono uppercase tracking-widest")}
        maxLength={short ? 12 : undefined}
        autoComplete="off"
        aria-invalid={Boolean(error)}
      />
      <FieldError message={error} />
    </>
  );
}

function FieldError({ message }: { message: string | null }) {
  return message ? (
    <p className="text-caption text-danger" role="alert">
      {message}
    </p>
  ) : null;
}

function NumberControl({
  field,
  runner,
  inputId,
  env,
  labelFor,
  fieldsById,
}: Props & { inputId: string }) {
  const value = useTextValue(runner, field);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof calculate> | null>(null);
  const unit = field.number?.unit;
  const canCalculate = Boolean(field.formula) && runner.lab.calculationsAllowed && !runner.readOnly;

  return (
    <div className="grid gap-2">
      <div className="relative">
        <input
          id={inputId}
          value={value}
          disabled={runner.readOnly}
          inputMode="decimal"
          autoComplete="off"
          onChange={(e) => {
            const next = e.target.value;
            setError(
              next.trim() && !NUMBER.test(next) ? "Enter a number, like 12.5 or 3e-4." : null,
            );
            runner.setValue(field.id, next.trim() ? next : null);
            setPreview(null);
          }}
          className={cn(blankClass, "h-11 font-mono text-lead tabular", unit && "pr-16")}
          aria-invalid={Boolean(error)}
        />
        {unit ? (
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-body text-ink-muted">
            {unit}
          </span>
        ) : null}
      </div>
      <FieldError message={error} />
      {canCalculate && field.formula ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setPreview(calculate(field.formula?.expression ?? "", env, field.number?.decimals))
              }
            >
              <Calculator />
              Calculate from your data
            </Button>
            {/* The formula spelled out is long; it is there to check, not to read every time. */}
            <details className="group min-w-0 flex-1 text-caption text-ink-muted">
              <summary className="cursor-pointer list-none font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink [&::-webkit-details-marker]:hidden">
                How it&apos;s worked out
              </summary>
              <p className="mt-2 leading-relaxed">
                {describeFormula(field.formula.expression, fieldsById)}
              </p>
            </details>
          </div>
          {preview ? (
            preview.ok ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 animate-fade-in">
                <span className="font-mono text-lead tabular text-pen">
                  = {preview.text}
                  {unit ? ` ${unit}` : ""}
                </span>
                <Button
                  size="sm"
                  onClick={() => {
                    runner.setValue(field.id, preview.text, { calculated: true, immediate: true });
                    setPreview(null);
                    setError(null);
                  }}
                >
                  Use this value
                </Button>
              </div>
            ) : (
              <p className="mt-2.5 text-caption text-pink-ink">
                {friendly(preview.message, labelFor)}
              </p>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DateControl({ field, runner, inputId }: Props & { inputId: string }) {
  const value = useTextValue(runner, field);
  return (
    <div className="flex gap-2">
      <Input
        id={inputId}
        value={value}
        disabled={runner.readOnly}
        placeholder="As you'd write it on the page"
        onChange={(e) => runner.setValue(field.id, e.target.value.trim() ? e.target.value : null)}
        className={cn(blankClass, "h-11 max-w-64")}
      />
      {runner.readOnly ? null : (
        <Button
          variant="secondary"
          onClick={() =>
            runner.setValue(
              field.id,
              new Date().toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
              { immediate: true },
            )
          }
        >
          Today
        </Button>
      )}
    </div>
  );
}

function ChoiceControl({ field, runner }: Props & { inputId: string }) {
  const stored = runner.values[field.id]?.value;
  const selected = new Set(
    stored && typeof stored === "object" && "selected" in stored ? stored.selected : [],
  );
  const multiple = field.choice?.multiple ?? false;
  const options = field.choice?.options ?? [];
  const toggle = (key: string) => {
    const next = new Set(multiple ? selected : []);
    if (selected.has(key)) next.delete(key);
    else next.add(key);
    runner.setValue(field.id, next.size ? { selected: [...next] } : null, { immediate: true });
  };
  return (
    <div
      role={multiple ? "group" : "radiogroup"}
      aria-label={field.label}
      className="grid gap-2 sm:grid-cols-2"
    >
      {options.map((o) => {
        const on = selected.has(o.key);
        return (
          <button
            key={o.key}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={on}
            disabled={runner.readOnly}
            onClick={() => toggle(o.key)}
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-xs border px-3.5 py-2.5 text-left text-body transition-colors disabled:cursor-default",
              on
                ? "border-pen bg-pen-soft text-ink"
                : "border-line-strong bg-surface hover:border-ink",
            )}
          >
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center border transition-colors",
                multiple ? "rounded-xs" : "rounded-full",
                on ? "border-pen bg-surface text-pen" : "border-ink bg-surface",
              )}
            >
              {on ? (
                multiple ? (
                  <Check className="size-4" strokeWidth={3.25} />
                ) : (
                  <span className="size-2.5 rounded-full bg-pen" />
                )
              ) : null}
            </span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function TableControl({ field, runner, env, labelFor }: Props & { inputId: string }) {
  const spec = field.table;
  const stored = runner.values[field.id]?.value;
  const cells = stored && typeof stored === "object" && "cells" in stored ? stored.cells : {};
  const baseInputs = new Set(spec?.cells.map((c) => `${c.row}\u0000${c.col}`));
  const [message, setMessage] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  if (!spec) return null;

  // Extra rows for more trials than the manual printed: Word tables only, as copies of the
  // last input row (the engine inserts them into the file the same way).
  const growth = runner.lab.document.format === "docx" ? tableGrowth(spec) : null;
  const growable = growth !== null;
  const lastRow = growth?.lastRow;
  const lastRowCols = growth?.columns ?? [];
  const storedExtras = Object.keys(cells)
    .map((k) => /^extra_(\d+)$/.exec(k)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  const extraCount = growable ? Math.min(MAX_EXTRA_ROWS, Math.max(added, ...storedExtras, 0)) : 0;
  const numbered = /^(.*?)(\d+)\s*$/.exec(lastRow?.label ?? "");
  const extraRows = Array.from({ length: extraCount }, (_, i) => ({
    key: `extra_${i + 1}`,
    label: numbered ? `${numbered[1]}${Number(numbered[2]) + i + 1}` : `Extra row ${i + 1}`,
  }));
  const rows = [...spec.rows, ...extraRows];
  const inputs = new Set([
    ...baseInputs,
    ...extraRows.flatMap((r) => lastRowCols.map((c) => `${r.key}\u0000${c.key}`)),
  ]);
  const columns = spec.columns.filter((c) =>
    rows.some((r) => inputs.has(`${r.key}\u0000${c.key}`)),
  );

  const write = (row: string, col: string, text: string, immediate = false) => {
    const next: Record<string, Record<string, string>> = {};
    const rows = new Set([...Object.keys(cells), row]);
    for (const r of rows) {
      const entries = Object.entries(cells[r] ?? {}).filter(([c]) => !(r === row && c === col));
      if (r === row && text.trim()) entries.push([col, text]);
      if (entries.length) next[r] = Object.fromEntries(entries);
    }
    runner.setValue(field.id, Object.keys(next).length ? { cells: next } : null, { immediate });
  };

  // Cells far from the other trials in their column: likely a decimal point or unit slip.
  const flags = new Map<string, Outlier>();
  for (const col of columns) {
    if (col.type !== "number") continue;
    const colRows = rows.filter((r) => inputs.has(`${r.key}\u0000${col.key}`));
    const found = outliers(
      colRows.map((r) => {
        const t = cells[r.key]?.[col.key] ?? "";
        return NUMBER.test(t) ? Number(t) : null;
      }),
    );
    for (const [i, o] of found) {
      const row = colRows[i];
      if (row) flags.set(`${row.key}\u0000${col.key}`, o);
    }
  }

  const calcColumn = (colKey: string, expression: string, decimals: number | null | undefined) => {
    const next: Record<string, Record<string, string>> = structuredClone(cells);
    let filled = 0;
    let firstError: string | null = null;
    for (const row of rows) {
      if (!inputs.has(`${row.key}\u0000${colKey}`)) continue;
      const rowValues: Record<string, number> = {};
      for (const [k, v] of Object.entries(cells[row.key] ?? {})) {
        if (NUMBER.test(v)) rowValues[k] = Number(v);
      }
      const result = calculate(expression, { ...env, row: rowValues }, decimals);
      if (result.ok) {
        (next[row.key] ??= {})[colKey] = result.text;
        filled++;
      } else {
        firstError ??= `${row.label}: ${friendly(result.message, labelFor)}`;
      }
    }
    if (filled) runner.setValue(field.id, { cells: next }, { calculated: true, immediate: true });
    setMessage(filled ? null : firstError);
  };

  return (
    <div className="grid gap-2">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <table className="w-full min-w-max border-separate border-spacing-0 overflow-hidden border border-ink text-small">
          <thead>
            <tr className="bg-surface-sunken">
              <th className="sticky left-0 z-10 bg-surface-sunken px-3 py-2 text-left text-caption font-medium text-ink-muted" />
              {columns.map((c) => (
                <th
                  key={c.key}
                  className="min-w-32 border-l border-line px-3 py-2 text-left align-bottom"
                >
                  <span className="block text-caption font-medium text-ink">{c.label}</span>
                  {c.unit ? (
                    <span className="block text-micro font-normal text-ink-faint">{c.unit}</span>
                  ) : null}
                  {c.formula && runner.lab.calculationsAllowed && !runner.readOnly ? (
                    <button
                      type="button"
                      onClick={() => calcColumn(c.key, c.formula ?? "", c.decimals)}
                      className="mt-1 inline-flex items-center gap-1 text-micro font-semibold text-pen underline hover:text-pen-hover"
                    >
                      <Calculator className="size-3" /> Calculate
                    </button>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-t border-line bg-surface px-3 py-2 text-left text-caption font-medium text-ink-muted"
                >
                  {row.label}
                </th>
                {columns.map((col) => {
                  const isInput = inputs.has(`${row.key}\u0000${col.key}`);
                  const text = cells[row.key]?.[col.key] ?? "";
                  const bad = col.type === "number" && text.trim() !== "" && !NUMBER.test(text);
                  const flagged = flags.has(`${row.key}\u0000${col.key}`);
                  return (
                    <td key={col.key} className="border-l border-t border-line p-0">
                      {isInput ? (
                        <input
                          value={text}
                          disabled={runner.readOnly}
                          inputMode={col.type === "number" ? "decimal" : "text"}
                          aria-label={`${row.label}, ${col.label}`}
                          aria-invalid={bad}
                          onChange={(e) => write(row.key, col.key, e.target.value)}
                          className={cn(
                            "h-11 w-full bg-transparent px-3 text-body text-pen outline-none transition-colors focus:bg-pen-soft disabled:cursor-default",
                            col.type === "number" && "font-mono tabular",
                            bad && "bg-danger-soft text-danger",
                            flagged && "bg-pink-soft",
                          )}
                        />
                      ) : (
                        <span className="block h-11 bg-surface-sunken" aria-hidden="true" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {growable && !runner.readOnly ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={extraCount >= MAX_EXTRA_ROWS}
            onClick={() => setAdded(extraCount + 1)}
          >
            <Plus />
            Add a row
          </Button>
          {extraCount ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const last = `extra_${extraCount}`;
                const next = Object.fromEntries(Object.entries(cells).filter(([k]) => k !== last));
                runner.setValue(field.id, Object.keys(next).length ? { cells: next } : null, {
                  immediate: true,
                });
                setAdded(extraCount - 1);
              }}
            >
              Remove the last added row
            </Button>
          ) : null}
        </div>
      ) : null}
      {flags.size ? (
        <ul className="grid gap-1" aria-live="polite">
          {[...flags].map(([key, o]) => {
            const [rowKey, colKey] = key.split("\u0000");
            const row = rows.find((r) => r.key === rowKey);
            const col = columns.find((c) => c.key === colKey);
            return (
              <li key={key} className="flex gap-2 text-caption text-ink">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-pink-ink" />
                <span>
                  <span className="font-semibold">
                    {row?.label}, {col?.label}:
                  </span>{" "}
                  {outlierMessage(o)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {message ? <p className="text-caption text-warning">{message}</p> : null}
    </div>
  );
}

function ImageControl({ field, runner }: Props & { inputId: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const stored = runner.values[field.id]?.value;
  const has = Boolean(stored && typeof stored === "object" && "blob" in stored);
  const url = runner.imageUrls[field.id];
  // A connected phone (spec/Tech.md, Phone camera for a session).
  const phone = usePhoneCamera();
  const phoneConnected = phone?.status.state === "connected";
  const fromPhone = Boolean(
    stored && typeof stored === "object" && "blob" in stored && phone?.phoneBlobs.has(stored.blob),
  );
  // A drawing keeps its strokes, so it can be reopened and edited.
  const drawn = Boolean(
    stored && typeof stored === "object" && "strokes" in stored && stored.strokes,
  );
  const backdropUrl = field.backdrop ? runner.lab.assetUrls[field.backdrop.blob] : undefined;
  const backdrop =
    field.backdrop && backdropUrl
      ? { url: backdropUrl, width: field.backdrop.width, height: field.backdrop.height }
      : null;

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose a photo or image file.");
      return;
    }
    setBusy(true);
    try {
      const prepared = await prepareImage(file);
      const value = await uploadImage(`/api/labs/${runner.lab.id}/images`, prepared);
      runner.setImageUrl(field.id, URL.createObjectURL(prepared.blob));
      runner.setValue(field.id, value, { immediate: true });
    } catch (error) {
      toast.error(
        error instanceof Error && !("status" in error) ? error.message : errorMessage(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2.5">
      {has && url && drawn && backdrop ? (
        // A drawing over the printed area is only the strokes: show them on that area.
        <div className="relative h-80 overflow-hidden border border-line-strong bg-surface-sunken">
          <Image
            src={backdrop.url}
            alt=""
            fill
            unoptimized
            className="pointer-events-none object-contain"
          />
          <Image
            src={url}
            alt={`Your drawing for ${field.label}`}
            fill
            unoptimized
            className="object-contain"
          />
        </div>
      ) : has && url ? (
        <div className="relative overflow-hidden border border-line-strong bg-surface-sunken">
          <Image
            src={url}
            alt={`Your image for ${field.label}`}
            width={800}
            height={500}
            unoptimized
            className="max-h-80 w-full object-contain"
          />
        </div>
      ) : null}
      {has && url && fromPhone ? (
        <p className="-mt-1 flex items-center gap-1.5 text-caption text-ink-muted">
          <Smartphone className="size-3.5" />
          From your phone
          {!runner.readOnly && phoneConnected ? ". Take another there to replace it." : null}
        </p>
      ) : !runner.readOnly && phoneConnected ? (
        <p className="flex items-center gap-1.5 text-caption font-semibold text-ink">
          <Smartphone className="size-3.5" />
          Take it on your phone. It shows up here as soon as you send it.
        </p>
      ) : null}
      {runner.readOnly ? null : (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? <Spinner /> : has ? <RefreshCw /> : <ImagePlus />}
            {has ? "Replace image" : "Upload image"}
          </Button>
          <Button variant="secondary" onClick={() => setDrawing(true)} disabled={busy}>
            <PenLine />
            {drawn ? "Edit drawing" : "Draw"}
          </Button>
          <Button
            variant="secondary"
            className="sm:hidden"
            onClick={() => cameraRef.current?.click()}
            disabled={busy}
          >
            <Camera />
            Take photo
          </Button>
          {phone?.available && !phoneConnected ? (
            <Button
              variant="secondary"
              className="hidden sm:inline-flex"
              onClick={phone.connect}
              disabled={busy}
            >
              <Smartphone />
              Use my phone's camera
            </Button>
          ) : null}
          {has ? (
            <Button
              variant="ghost"
              onClick={() => runner.setValue(field.id, null, { immediate: true })}
              disabled={busy}
            >
              <Trash2 />
              Remove
            </Button>
          ) : null}
        </div>
      )}
      {runner.readOnly ? null : (
        <DrawingPad
          open={drawing}
          onOpenChange={setDrawing}
          label={field.label}
          backdrop={backdrop}
          strokesUrl={drawn ? (runner.lab.strokeUrls[field.id] ?? null) : null}
          uploadEndpoint={`/api/labs/${runner.lab.id}/images`}
          onSaved={(value, previewUrl) => {
            runner.setImageUrl(field.id, previewUrl);
            runner.setValue(field.id, value, { immediate: true });
          }}
        />
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
