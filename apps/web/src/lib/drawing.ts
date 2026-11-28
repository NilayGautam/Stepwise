/**
 * Drawings made in Stepwise (spec/Tech.md, Drawing pad and drawing areas).
 *
 * A drawing is saved twice: as a PNG that goes into the manual, and as its strokes, so it can be
 * reopened and edited. Strokes use coordinates from 0 to 1 across the drawing, so they replay at
 * any canvas size; a stroke's size is a fraction of the drawing's width.
 */
export type Tool = "pen" | "line" | "eraser";

/** x and y from 0 to 1; pressure from 0 to 1 when a stylus reports it. */
export type Point = [x: number, y: number] | [x: number, y: number, pressure: number];

export type Stroke = { tool: Tool; color: string; size: number; points: Point[] };

export type Drawing = {
  v: 1;
  /** The drawing's shape, in pixels of the exported PNG. */
  width: number;
  height: number;
  /** True when it was drawn over a printed area: exported transparent, with that area's shape. */
  backdrop: boolean;
  strokes: Stroke[];
};

/** Spectral order, so a spectrum can be drawn in color. Black is the manual's ink. */
export const PALETTE = [
  { name: "Black", value: "#141414" },
  { name: "Red", value: "#d42a2a" },
  { name: "Orange", value: "#ec7a12" },
  { name: "Yellow", value: "#e8b900" },
  { name: "Green", value: "#23913d" },
  { name: "Blue", value: "#1f3fcf" },
  { name: "Violet", value: "#7a2fbf" },
] as const;

/** Stroke sizes as a fraction of the drawing's width. */
export const SIZES = [
  { name: "Fine", value: 0.004 },
  { name: "Medium", value: 0.008 },
  { name: "Bold", value: 0.016 },
] as const;

/** The eraser is wider than the widest pen, so a slip is quick to fix. */
export const ERASER_SIZE = 0.04;

/** Longest side of an exported drawing. */
export const MAX_EXPORT_PX = 2000;
/** Shape of a drawing with no printed area under it. */
export const DEFAULT_ASPECT = 4 / 3;

const MAX_STROKES = 5000;
const MAX_POINTS = 20000;
const COLOR = /^#[0-9a-f]{6}$/i;

/** The exported PNG's size: the printed area's shape, or 4:3, with the long side capped. */
export function exportSize(backdrop: { width: number; height: number } | null): {
  width: number;
  height: number;
} {
  const aspect =
    backdrop && backdrop.width > 0 && backdrop.height > 0
      ? backdrop.width / backdrop.height
      : DEFAULT_ASPECT;
  const long = backdrop
    ? Math.min(MAX_EXPORT_PX, Math.max(1200, backdrop.width, backdrop.height))
    : 1600;
  return aspect >= 1
    ? { width: long, height: Math.max(1, Math.round(long / aspect)) }
    : { width: Math.max(1, Math.round(long * aspect)), height: long };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

/** Undo and redo over whole states, so Clear can be undone like any stroke. */
export type History = { past: Stroke[][]; present: Stroke[]; future: Stroke[][] };

export function history(strokes: Stroke[] = []): History {
  return { past: [], present: strokes, future: [] };
}

export function addStroke(h: History, stroke: Stroke): History {
  if (stroke.points.length === 0) return h;
  return { past: [...h.past, h.present], present: [...h.present, stroke], future: [] };
}

export function clearAll(h: History): History {
  if (h.present.length === 0) return h;
  return { past: [...h.past, h.present], present: [], future: [] };
}

export function undo(h: History): History {
  const prev = h.past.at(-1);
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  const [next, ...rest] = h.future;
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: rest };
}

export const canUndo = (h: History) => h.past.length > 0;
export const canRedo = (h: History) => h.future.length > 0;

// ---------------------------------------------------------------------------
// Saving and loading
// ---------------------------------------------------------------------------

const round = (n: number) => Math.round(n * 10000) / 10000;

export function serializeDrawing(d: Drawing): string {
  return JSON.stringify({
    ...d,
    strokes: d.strokes.map((s) => ({
      ...s,
      size: round(s.size),
      points: s.points.map((p) => p.map(round)),
    })),
  });
}

function isUnit(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= -0.5 && n <= 1.5;
}

function parsePoint(raw: unknown): Point | null {
  if (!Array.isArray(raw) || (raw.length !== 2 && raw.length !== 3)) return null;
  if (!raw.every(isUnit)) return null;
  const [x, y, p] = raw;
  if (x === undefined || y === undefined) return null;
  return p === undefined ? [x, y] : [x, y, Math.min(1, Math.max(0, p))];
}

function parseStroke(raw: unknown): Stroke | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (s.tool !== "pen" && s.tool !== "line" && s.tool !== "eraser") return null;
  if (typeof s.color !== "string" || !COLOR.test(s.color)) return null;
  if (typeof s.size !== "number" || !(s.size > 0 && s.size <= 0.2)) return null;
  if (!Array.isArray(s.points) || s.points.length === 0 || s.points.length > MAX_POINTS) {
    return null;
  }
  const points: Point[] = [];
  for (const p of s.points) {
    const point = parsePoint(p);
    if (!point) return null;
    points.push(point);
  }
  return { tool: s.tool, color: s.color, size: s.size, points };
}

/** Read saved strokes; null when they are not a drawing this version understands. */
export function parseDrawing(text: string): Drawing | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  if (d.v !== 1) return null;
  const size = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 10000;
  if (!size(d.width) || !size(d.height)) return null;
  if (!Array.isArray(d.strokes) || d.strokes.length > MAX_STROKES) return null;
  const strokes: Stroke[] = [];
  for (const s of d.strokes) {
    const stroke = parseStroke(s);
    if (!stroke) return null;
    strokes.push(stroke);
  }
  return {
    v: 1,
    width: d.width as number,
    height: d.height as number,
    backdrop: d.backdrop === true,
    strokes,
  };
}

// ---------------------------------------------------------------------------
// Drawing onto a canvas
// ---------------------------------------------------------------------------

/** The subset of CanvasRenderingContext2D replay needs, so it can be tested without a canvas. */
export type Ctx = Pick<
  CanvasRenderingContext2D,
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "quadraticCurveTo"
  | "arc"
  | "stroke"
  | "fill"
  | "save"
  | "restore"
> & {
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalCompositeOperation: GlobalCompositeOperation;
};

/** A stylus's pressure scales the line: light touch thinner, firm touch thicker. */
function widthAt(base: number, p: Point): number {
  const pressure = p[2];
  return pressure === undefined ? base : base * (0.4 + 1.2 * pressure);
}

/** Draw one stroke onto a canvas `width` x `height` pixels. Erasing clears earlier strokes. */
export function drawStroke(ctx: Ctx, stroke: Stroke, width: number, height: number): void {
  const pts =
    stroke.tool === "line" && stroke.points.length > 1
      ? [stroke.points[0], stroke.points.at(-1)].filter((p): p is Point => p !== undefined)
      : stroke.points;
  const first = pts[0];
  if (!first) return;
  const base = Math.max(0.5, stroke.size * width);
  const xy = (p: Point): [number, number] => [p[0] * width, p[1] * height];
  ctx.save();
  ctx.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (pts.length === 1) {
    // A tap leaves a dot.
    const [x, y] = xy(first);
    ctx.beginPath();
    ctx.arc(x, y, widthAt(base, first) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  if (stroke.tool === "line" || pts.length === 2) {
    const [x0, y0] = xy(first);
    const [x1, y1] = xy(pts[pts.length - 1] ?? first);
    ctx.lineWidth = base;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // A smooth curve through the midpoints, drawn piece by piece so pressure can vary the width.
  let [px, py] = xy(first);
  for (const [i, cur] of pts.entries()) {
    const next = pts[i + 1];
    if (i === 0) continue;
    if (!next) break;
    const [cx, cy] = xy(cur);
    const [nx, ny] = xy(next);
    const mx = (cx + nx) / 2;
    const my = (cy + ny) / 2;
    ctx.lineWidth = widthAt(base, cur);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(cx, cy, mx, my);
    ctx.stroke();
    px = mx;
    py = my;
  }
  const last = pts.at(-1) ?? first;
  const [lx, ly] = xy(last);
  ctx.lineWidth = widthAt(base, last);
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(lx, ly);
  ctx.stroke();
  ctx.restore();
}

export function drawStrokes(ctx: Ctx, strokes: Stroke[], width: number, height: number): void {
  for (const s of strokes) drawStroke(ctx, s, width, height);
}

/** Whether any ink is left after erasing; an empty drawing is not worth saving. */
export function hasInk(strokes: Stroke[]): boolean {
  return strokes.some((s) => s.tool !== "eraser");
}
