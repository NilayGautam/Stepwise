import { describe, expect, it } from "vitest";

import {
  addStroke,
  canRedo,
  canUndo,
  clearAll,
  drawStroke,
  exportSize,
  hasInk,
  history,
  parseDrawing,
  redo,
  serializeDrawing,
  undo,
  type Ctx,
  type Drawing,
  type Stroke,
} from "./drawing";

const pen = (points: Stroke["points"], color = "#141414"): Stroke => ({
  tool: "pen",
  color,
  size: 0.008,
  points,
});

describe("history", () => {
  it("undoes and redoes strokes, and clear is undoable", () => {
    let h = history();
    h = addStroke(h, pen([[0, 0]]));
    h = addStroke(h, pen([[1, 1]]));
    h = clearAll(h);
    expect(h.present).toHaveLength(0);
    h = undo(h);
    expect(h.present).toHaveLength(2);
    h = undo(h);
    expect(h.present).toHaveLength(1);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toHaveLength(2);
    h = addStroke(h, pen([[0.5, 0.5]]));
    expect(canRedo(h)).toBe(false);
    expect(canUndo(h)).toBe(true);
  });

  it("ignores empty strokes and clearing nothing", () => {
    const h = history();
    expect(addStroke(h, pen([]))).toBe(h);
    expect(clearAll(h)).toBe(h);
    expect(undo(h)).toBe(h);
  });
});

describe("saving and loading", () => {
  const drawing: Drawing = {
    v: 1,
    width: 1600,
    height: 1200,
    backdrop: true,
    strokes: [
      pen([
        [0.123456, 0.5, 0.7],
        [0.2, 0.6],
      ]),
      { tool: "eraser", color: "#141414", size: 0.04, points: [[0.1, 0.1]] },
    ],
  };

  it("round-trips with rounded coordinates", () => {
    const back = parseDrawing(serializeDrawing(drawing));
    expect(back?.strokes[0]?.points[0]).toEqual([0.1235, 0.5, 0.7]);
    expect(back?.backdrop).toBe(true);
    expect(back?.strokes).toHaveLength(2);
  });

  it("rejects anything that isn't a version 1 drawing", () => {
    expect(parseDrawing("not json")).toBeNull();
    expect(parseDrawing(JSON.stringify({ ...drawing, v: 2 }))).toBeNull();
    expect(parseDrawing(JSON.stringify({ ...drawing, width: -1 }))).toBeNull();
    const bad = (s: object) => JSON.stringify({ ...drawing, strokes: [s] });
    expect(parseDrawing(bad({ ...pen([[0, 0]]), tool: "spray" }))).toBeNull();
    expect(parseDrawing(bad({ ...pen([[0, 0]]), color: "red" }))).toBeNull();
    expect(parseDrawing(bad(pen([[0, "a"]] as never)))).toBeNull();
    expect(parseDrawing(bad(pen([])))).toBeNull();
  });
});

describe("exportSize", () => {
  it("keeps the printed area's shape and caps the long side", () => {
    expect(exportSize({ width: 600, height: 300 })).toEqual({ width: 1200, height: 600 });
    expect(exportSize({ width: 3000, height: 6000 })).toEqual({ width: 1000, height: 2000 });
    expect(exportSize(null)).toEqual({ width: 1600, height: 1200 });
  });
});

function recorder() {
  const calls: string[] = [];
  const ctx = {
    lineWidth: 0,
    lineCap: "butt",
    lineJoin: "miter",
    strokeStyle: "",
    fillStyle: "",
    globalCompositeOperation: "source-over",
    beginPath: () => calls.push("begin"),
    moveTo: (x: number, y: number) => calls.push(`move ${x},${y}`),
    lineTo: (x: number, y: number) => calls.push(`line ${x},${y}`),
    quadraticCurveTo: () => calls.push("curve"),
    arc: () => calls.push("arc"),
    stroke: () => calls.push("stroke"),
    fill: () => calls.push("fill"),
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
  } satisfies Ctx;
  return { ctx, calls };
}

describe("drawStroke", () => {
  it("draws a straight line between the first and last point only", () => {
    const { ctx, calls } = recorder();
    drawStroke(
      ctx,
      {
        tool: "line",
        color: "#141414",
        size: 0.01,
        points: [
          [0, 0],
          [0.3, 0.9],
          [1, 0.5],
        ],
      },
      100,
      50,
    );
    expect(calls).toContain("move 0,0");
    expect(calls).toContain("line 100,25");
    expect(calls).not.toContain("curve");
  });

  it("erases with destination-out and draws a dot for a tap", () => {
    const { ctx, calls } = recorder();
    let mode = "";
    const spy = new Proxy(ctx, {
      set(target, key, value) {
        if (key === "globalCompositeOperation") mode = value as string;
        return Reflect.set(target, key, value);
      },
    });
    drawStroke(spy, { tool: "eraser", color: "#141414", size: 0.04, points: [[0.5, 0.5]] }, 10, 10);
    expect(mode).toBe("destination-out");
    expect(calls).toContain("arc");
  });

  it("smooths a pen stroke into curves", () => {
    const { ctx, calls } = recorder();
    drawStroke(
      ctx,
      pen([
        [0, 0],
        [0.1, 0.1],
        [0.2, 0],
        [0.3, 0.1],
      ]),
      100,
      100,
    );
    expect(calls.filter((c) => c === "curve")).toHaveLength(2);
  });
});

it("an eraser-only drawing has no ink", () => {
  expect(hasInk([{ tool: "eraser", color: "#141414", size: 0.04, points: [[0, 0]] }])).toBe(false);
  expect(hasInk([pen([[0, 0]])])).toBe(true);
});
