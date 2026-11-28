import type { TemplateField } from "@stepwise/schema";
import { describeFormula } from "./describe-formula";
import { describe, expect, it } from "vitest";

const fields = new Map<string, TemplateField>([
  [
    "s2_molar_mass",
    { id: "s2_molar_mass", label: "Molar mass of KHP", type: "number" } as TemplateField,
  ],
  [
    "s3_data",
    {
      id: "s3_data",
      label: "Data",
      type: "table",
      table: {
        columns: [
          { key: "mass", label: "Mass KHP (g)" },
          { key: "volume", label: "Volume NaOH (mL)" },
        ],
        rows: [{ key: "trial_1", label: "Trial 1" }],
        cells: [],
      },
    } as unknown as TemplateField,
  ],
]);

describe("describeFormula", () => {
  it("uses labels for fields, cells, and columns", () => {
    expect(
      describeFormula(
        "(s3_data[trial_1][mass] / s2_molar_mass) / (s3_data[trial_1][volume] / 1000)",
        fields,
      ),
    ).toBe("(Mass KHP (g) (Trial 1) ÷ Molar mass of KHP) ÷ (Volume NaOH (mL) (Trial 1) ÷ 1000)");
    expect(describeFormula("mean(s3_data[*][volume])", fields)).toBe("mean(all Volume NaOH (mL))");
  });

  it("leaves unknown references alone", () => {
    expect(describeFormula("s9_unknown * 2", fields)).toBe("s9_unknown × 2");
  });
});
