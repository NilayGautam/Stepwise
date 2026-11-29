import type { Section, TemplateField } from "@stepwise/schema";
import { describe, expect, it } from "vitest";

import { applySpotDecisions, openSpots } from "./spots";

function field(id: string, extra: Partial<TemplateField> = {}): TemplateField {
  return {
    id,
    section_id: id.split("_")[0] ?? "s1",
    label: id,
    type: "text",
    kind: "response",
    required: true,
    confidence: "low",
    confidence_note: "Check this",
    multiline: true,
    help: null,
    number: null,
    choice: null,
    table: null,
    formula: null,
    anchor: null,
    source: [],
    spot: { reason: "A drawn frame", context: "Sketch ⟦⟧", crop: null, can_hold_image: true },
    backdrop: null,
    ...extra,
  };
}

function section(id: string, fields: TemplateField[], steps: [string, string[], string?][]) {
  return {
    id,
    index: Number(id.slice(1)) - 1,
    title: id,
    phase: "in_lab",
    summary: "",
    fields,
    steps: steps.map(([sid, ids, kind]) => ({
      id: sid,
      section_id: id,
      kind: kind ?? (ids.length ? "input" : "action"),
      title: sid,
      detail: null,
      safety: null,
      materials: [],
      figure_ids: [],
      field_ids: ids,
      source: [],
      duration_minutes: null,
      depends_on: [],
      during_wait: null,
    })),
    passages: [],
    figures: [],
  } as Section;
}

describe("applySpotDecisions", () => {
  const sections = [
    section(
      "s1",
      [field("s1_a"), field("s1_b"), field("s1_plain", { spot: null })],
      [
        ["s1_st1", ["s1_a"]],
        ["s1_st2", ["s1_b", "s1_plain"]],
      ],
    ),
    section("s2", [field("s2_c", { spot: null })], [["s2_st1", ["s1_a", "s2_c"]]]),
  ];

  it("returns the template unchanged with no decisions", () => {
    expect(applySpotDecisions(sections, {}).sections).toBe(sections);
  });

  it("hides a field and the step that only collected it, across sections", () => {
    const { sections: out, hidden } = applySpotDecisions(sections, { s1_a: "not_input" });
    expect(hidden.map((f) => f.id)).toEqual(["s1_a"]);
    expect(out[0]?.steps.map((s) => s.id)).toEqual(["s1_st2"]);
    expect(out[1]?.steps[0]?.field_ids).toEqual(["s2_c"]);
    expect(out[0]?.fields.map((f) => f.id)).toEqual(["s1_b", "s1_plain"]);
  });

  it("turns a field into an image input and confirms written ones", () => {
    const { sections: out } = applySpotDecisions(sections, { s1_a: "image", s1_b: "input" });
    const [a, b] = out[0]?.fields ?? [];
    expect(a?.type).toBe("image");
    expect(a?.confidence).toBe("high");
    expect(b?.type).toBe("text");
    expect(b?.confidence).toBe("high");
  });

  it("never makes an image of a space that can't hold one", () => {
    const inline = [
      section(
        "s1",
        [field("s1_x", { spot: { reason: "", context: "", crop: null, can_hold_image: false } })],
        [["s1_st1", ["s1_x"]]],
      ),
    ];
    expect(applySpotDecisions(inline, { s1_x: "image" }).sections[0]?.fields[0]?.type).toBe("text");
  });

  it("lets the student write where Stepwise guessed a picture", () => {
    const guess = [
      section("s1", [field("s1_p", { type: "image", multiline: false })], [["s1_st1", ["s1_p"]]]),
    ];
    const written = applySpotDecisions(guess, { s1_p: "input" }).sections[0]?.fields[0];
    expect(written?.type).toBe("text");
    expect(written?.multiline).toBe(true);
    expect(applySpotDecisions(guess, { s1_p: "image" }).sections[0]?.fields[0]?.type).toBe("image");
  });

  it("ignores decisions on fields Stepwise was sure about", () => {
    const { sections: out } = applySpotDecisions(sections, { s1_plain: "not_input" });
    expect(out[0]?.fields.map((f) => f.id)).toContain("s1_plain");
  });

  it("lists unanswered spots in manual order", () => {
    expect(openSpots(sections, { s1_a: "input" }).map((f) => f.id)).toEqual(["s1_b"]);
  });
});
