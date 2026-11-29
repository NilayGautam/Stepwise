import type { Section, TemplateField } from "@stepwise/schema";
import { describe, expect, it } from "vitest";

import { flattenSteps } from "./lab-types";

const field = (id: string) => ({ id, section_id: id.split("_")[0] }) as TemplateField;

function section(id: string, fieldIds: string[], steps: [string, string[]][]): Section {
  return {
    id,
    fields: fieldIds.map(field),
    steps: steps.map(([sid, ids]) => ({ id: sid, section_id: id, field_ids: ids })),
  } as unknown as Section;
}

describe("flattenSteps", () => {
  const steps = flattenSteps([
    section("s1", ["s1_mass"], [["weigh", ["s1_mass"]]]),
    section(
      "s2",
      ["s2_table", "s2_avg"],
      [
        ["trial1", ["s2_table"]],
        ["repeat", ["s2_table"]],
        ["average", ["s2_avg", "s2_table", "s1_mass"]],
      ],
    ),
  ]);
  const by = (id: string) => steps.find((s) => s.step.id === id);

  it("collects an answer where it first appears", () => {
    expect(by("weigh")?.fields.map((f) => f.id)).toEqual(["s1_mass"]);
    expect(by("trial1")?.fields.map((f) => f.id)).toEqual(["s2_table"]);
  });

  it("still collects an answer listed again in its own section", () => {
    expect(by("repeat")?.fields.map((f) => f.id)).toEqual(["s2_table"]);
    expect(by("average")?.fields.map((f) => f.id)).toEqual(["s2_avg", "s2_table"]);
  });

  it("only uses an answer from an earlier section, pointing at the step that collects it", () => {
    expect(by("average")?.uses).toEqual([{ field: field("s1_mass"), home: 0 }]);
  });
});
