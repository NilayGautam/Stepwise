"use client";

import type { ImageValue } from "@stepwise/schema";
import { Eraser, Minus, PenLine, Redo2, Trash2, Undo2, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api";
import {
  addStroke,
  canRedo,
  canUndo,
  clearAll,
  drawStroke,
  drawStrokes,
  ERASER_SIZE,
  exportSize,
  hasInk,
  history,
  PALETTE,
  parseDrawing,
  redo,
  serializeDrawing,
  SIZES,
  undo,
  type Drawing,
  type History,
  type Point,
  type Stroke,
  type Tool,
} from "@/lib/drawing";
import { uploadImage } from "@/lib/image-upload";
import { cn } from "@/lib/utils";

export type DrawingBackdrop = { url: string; width: number; height: number };

export type DrawingPadProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the drawing is for, e.g. the field's label. */
  label: string;
  /** The printed area (scale, graph paper, frame) to draw on; only the strokes are saved. */
  backdrop?: DrawingBackdrop | null;
  /** The saved strokes of the drawing being edited. */
  strokesUrl?: string | null;
  /** Hands out upload URLs: `/api/labs/<id>/images` or `/api/cam/<token>/images`. */
  uploadEndpoint: string;
  /** Called with the uploaded drawing and a local URL for its preview. */
  onSaved: (value: ImageValue, previewUrl: string) => void | Promise<void>;
};

/**
 * The drawing pad (spec/Tech.md, Drawing pad and drawing areas): pen, straight line, eraser,
 * undo and redo, clear, and a seven-color palette, for finger, stylus, and mouse.
 * Drawing can't be done from the keyboard, so every image input keeps its upload button beside
 * this one.
 */
export function DrawingPad(props: DrawingPadProps) {
  const { open, onOpenChange } = props;
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const request = (next: boolean) => {
    if (!next && dirty) {
      setConfirming(true);
      return;
    }
    onOpenChange(next);
  };
  return (
    <DialogPrimitive.Root open={open} onOpenChange={request}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col bg-paper focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-[min(880px,calc(100dvh-4rem))] sm:w-[min(1120px,calc(100vw-4rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sm sm:border sm:border-ink sm:data-[state=open]:animate-pop-in dark:sm:border-line-strong"
          onPointerDownOutside={(e) => e.preventDefault()}
        >
          {open ? (
            <Pad
              {...props}
              onDirty={setDirty}
              confirming={confirming}
              onConfirming={setConfirming}
              onClose={() => {
                setDirty(false);
                setConfirming(false);
                onOpenChange(false);
              }}
              onRequestClose={() => request(false)}
            />
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

type PadProps = DrawingPadProps & {
  onDirty: (dirty: boolean) => void;
  confirming: boolean;
  onConfirming: (confirming: boolean) => void;
  onClose: () => void;
  onRequestClose: () => void;
};

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function Pad({
  label,
  backdrop = null,
  strokesUrl = null,
  uploadEndpoint,
  onSaved,
  onDirty,
  confirming,
  onConfirming,
  onClose,
  onRequestClose,
}: PadProps) {
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState<string>(PALETTE[0].value);
  const [size, setSize] = useState<number>(SIZES[1].value);
  const [hist, setHist] = useState<History>(() => history());
  const [loading, setLoading] = useState(Boolean(strokesUrl));
  const [saving, setSaving] = useState(false);
  // The shape of the drawing being edited wins, so reopening never stretches it.
  const [shape, setShape] = useState(() => exportSize(backdrop));
  const aspect = shape.width / shape.height;

  // Load the saved strokes when editing.
  useEffect(() => {
    if (!strokesUrl) return;
    let cancelled = false;
    fetch(strokesUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((text) => {
        if (cancelled) return;
        const saved = parseDrawing(text);
        if (!saved) throw new Error("unreadable");
        setShape({ width: saved.width, height: saved.height });
        setHist(history(saved.strokes));
      })
      .catch(() => {
        if (!cancelled) toast.error("Couldn't reopen your drawing. You can draw it again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [strokesUrl]);

  const dirty = canUndo(hist);
  // Synchronous, so Escape pressed right after a stroke still asks before discarding it.
  useLayoutEffect(() => onDirty(dirty), [dirty, onDirty]);

  // Fit the sheet into the space it has, keeping its shape.
  const areaRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const fit = () => {
      const style = getComputedStyle(area);
      const w = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const h = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (w <= 0 || h <= 0) return;
      const width = Math.floor(Math.min(w, h * aspect));
      setBox({ w: width, h: Math.floor(width / aspect) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => observer.disconnect();
  }, [aspect]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const committed = useRef<HTMLCanvasElement | null>(null);
  const current = useRef<Stroke | null>(null);
  const pointer = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  const paint = useCallback(() => {
    frame.current = null;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !box) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (committed.current) ctx.drawImage(committed.current, 0, 0);
    if (current.current) {
      const dpr = canvas.width / box.w;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStroke(ctx, current.current, box.w, box.h);
    }
  }, [box]);

  const schedule = useCallback(() => {
    frame.current ??= requestAnimationFrame(paint);
  }, [paint]);

  // Redraw the finished strokes whenever they or the sheet's size change.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !box) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(box.w * dpr);
    const h = Math.round(box.h * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const layer = document.createElement("canvas");
    layer.width = w;
    layer.height = h;
    const ctx = layer.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStrokes(ctx, hist.present, box.w, box.h);
    committed.current = layer;
    paint();
  }, [hist.present, box, paint]);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const pointAt = (e: PointerEvent | ReactPointerEvent): Point => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return e.pointerType === "pen" && e.pressure > 0 ? [x, y, e.pressure] : [x, y];
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (loading || saving || pointer.current !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = e.pointerId;
    current.current = {
      tool,
      color: tool === "eraser" ? PALETTE[0].value : color,
      size: tool === "eraser" ? ERASER_SIZE : size,
      points: [pointAt(e)],
    };
    schedule();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = current.current;
    if (!stroke || e.pointerId !== pointer.current || !box) return;
    // Coalesced events keep fast strokes smooth; older Safari doesn't have them.
    const native: Partial<Pick<PointerEvent, "getCoalescedEvents">> = e.nativeEvent;
    const events = native.getCoalescedEvents?.() ?? [];
    const points = (events.length ? events : [e.nativeEvent]).map(pointAt);
    if (stroke.tool === "line") {
      const first = stroke.points[0];
      const last = points.at(-1);
      if (first && last) stroke.points = [first, last];
    } else {
      for (const p of points) {
        const prev = stroke.points.at(-1);
        // Skip points closer than half a pixel; they only add weight.
        if (prev && Math.hypot((p[0] - prev[0]) * box.w, (p[1] - prev[1]) * box.h) < 0.5) {
          continue;
        }
        stroke.points.push(p);
      }
    }
    schedule();
  };

  const finish = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    const stroke = current.current;
    current.current = null;
    if (stroke) setHist((h) => addStroke(h, stroke));
    schedule();
  };

  const doUndo = useCallback(() => setHist(undo), []);
  const doRedo = useCallback(() => setHist(redo), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac() ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        doRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo]);

  async function save() {
    setSaving(true);
    try {
      const drawing: Drawing = {
        v: 1,
        width: shape.width,
        height: shape.height,
        backdrop: Boolean(backdrop),
        strokes: hist.present,
      };
      const blob = await renderDrawing(drawing);
      const value = await uploadImage(
        uploadEndpoint,
        { blob, type: "image/png", width: drawing.width, height: drawing.height },
        serializeDrawing(drawing),
      );
      await onSaved(value, URL.createObjectURL(blob));
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error && !("status" in error) ? error.message : errorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  }

  const mod = isMac() ? "⌘" : "Ctrl+";
  const inked = hasInk(hist.present);

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-ink pl-4 pr-2 sm:pl-5">
        <DialogPrimitive.Title className="min-w-0 flex-1 truncate font-display text-title leading-tight text-ink">
          Draw: {label}
        </DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          Draw with a finger, a stylus, or the mouse. You can also close this and upload a picture
          instead.
        </DialogPrimitive.Description>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onRequestClose}>
          <X />
        </Button>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-3 py-2 sm:px-5">
        <Group label="Tool">
          <ToolButton active={tool === "pen"} onClick={() => setTool("pen")} label="Pen">
            <PenLine />
          </ToolButton>
          <ToolButton
            active={tool === "line"}
            onClick={() => setTool("line")}
            label="Straight line"
          >
            <Minus className="-rotate-45" />
          </ToolButton>
          <ToolButton active={tool === "eraser"} onClick={() => setTool("eraser")} label="Eraser">
            <Eraser />
          </ToolButton>
        </Group>
        <Group label="Color">
          {PALETTE.map((c) => {
            const on = color === c.value && tool !== "eraser";
            return (
              <button
                key={c.value}
                type="button"
                aria-label={c.name}
                aria-pressed={on}
                title={c.name}
                onClick={() => {
                  setColor(c.value);
                  if (tool === "eraser") setTool("pen");
                }}
                className={cn(
                  "grid size-9 place-items-center rounded-xs border transition-colors",
                  on
                    ? "border-ink bg-surface-sunken"
                    : "border-transparent hover:border-line-strong",
                )}
              >
                <span
                  className="size-5 rounded-xs ring-1 ring-ink/15"
                  style={{ backgroundColor: c.value }}
                />
              </button>
            );
          })}
        </Group>
        <Group label="Size">
          {SIZES.map((s, i) => (
            <ToolButton
              key={s.name}
              active={size === s.value && tool !== "eraser"}
              onClick={() => {
                setSize(s.value);
                if (tool === "eraser") setTool("pen");
              }}
              label={`${s.name} line`}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: 4 + i * 4, height: 4 + i * 4 }}
              />
            </ToolButton>
          ))}
        </Group>
        <div className="flex flex-1 items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={doUndo}
            disabled={!canUndo(hist)}
            aria-label="Undo"
            title={`Undo (${mod}Z)`}
          >
            <Undo2 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={doRedo}
            disabled={!canRedo(hist)}
            aria-label="Redo"
            title={`Redo (${isMac() ? "⇧⌘Z" : "Ctrl+Y"})`}
          >
            <Redo2 />
          </Button>
          <Button
            variant="ghost"
            onClick={() => setHist(clearAll)}
            disabled={hist.present.length === 0}
            className="px-3"
          >
            <Trash2 />
            Clear
          </Button>
        </div>
      </div>

      <div
        ref={areaRef}
        className="relative grid min-h-0 flex-1 place-items-center bg-surface-sunken p-3 sm:p-6"
      >
        {box ? (
          <div
            className="relative border border-ink bg-white"
            style={{ width: box.w + 2, height: box.h + 2 }}
          >
            {backdrop ? (
              // eslint-disable-next-line @next/next/no-img-element -- a short-lived blob URL
              <img
                src={backdrop.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 size-full select-none"
              />
            ) : null}
            <canvas
              ref={canvasRef}
              aria-label={`Drawing area for ${label}`}
              role="img"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finish}
              onPointerCancel={finish}
              onContextMenu={(e) => e.preventDefault()}
              className={cn(
                "absolute inset-0 size-full touch-none select-none",
                tool === "eraser" ? "cursor-cell" : "cursor-crosshair",
              )}
            />
            {loading ? (
              <div className="absolute inset-0 grid place-items-center bg-white/70">
                <Spinner />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ink px-4 py-3 sm:px-5">
        {confirming ? (
          <>
            <p className="min-w-0 flex-1 basis-48 text-small font-semibold text-ink" role="alert">
              Close without saving this drawing?
            </p>
            <Button variant="secondary" onClick={() => onConfirming(false)}>
              Keep drawing
            </Button>
            <Button variant="danger" onClick={onClose}>
              Discard
            </Button>
          </>
        ) : (
          <>
            <p className="hidden min-w-0 flex-1 text-caption text-ink-muted sm:block">
              {backdrop
                ? "You're drawing on the manual's own page. Only your lines are added to it."
                : "Your drawing goes into the manual as a picture."}
            </p>
            <div className="flex flex-1 justify-end gap-2 sm:flex-none">
              <Button variant="secondary" onClick={onRequestClose} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={() => void save()} loading={saving} disabled={!inked || loading}>
                Save drawing
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      {children}
    </div>
  );
}

/** A tool toggle. The chosen one flips to ink with paper text (DESIGN.md, Inverse Ink Rule). */
function ToolButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-10 place-items-center rounded-xs transition-colors [&_svg]:size-5",
        active ? "bg-ink text-paper" : "text-ink hover:bg-surface",
      )}
    >
      {children}
    </button>
  );
}

/** The PNG that goes into the manual: strokes only over a printed area, on white otherwise. */
async function renderDrawing(drawing: Drawing): Promise<Blob> {
  const layer = document.createElement("canvas");
  layer.width = drawing.width;
  layer.height = drawing.height;
  const ctx = layer.getContext("2d");
  if (!ctx) throw new Error("Your browser can't save drawings.");
  drawStrokes(ctx, drawing.strokes, drawing.width, drawing.height);
  let out = layer;
  if (!drawing.backdrop) {
    out = document.createElement("canvas");
    out.width = drawing.width;
    out.height = drawing.height;
    const octx = out.getContext("2d");
    if (!octx) throw new Error("Your browser can't save drawings.");
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(layer, 0, 0);
  }
  return new Promise<Blob>((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Couldn't save the drawing."))),
      "image/png",
    ),
  );
}
