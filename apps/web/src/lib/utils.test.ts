import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("keeps a color next to a named type size", () => {
    expect(cn("text-ink", "text-lead")).toBe("text-ink text-lead");
    expect(cn("text-hl-ink text-title-lg")).toBe("text-hl-ink text-title-lg");
  });

  it("lets a later type size replace an earlier one", () => {
    expect(cn("text-body", "text-lead")).toBe("text-lead");
    expect(cn("text-sm", "text-caption")).toBe("text-caption");
  });
});
