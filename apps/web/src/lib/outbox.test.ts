import { describe, expect, it } from "vitest";

import { Outbox } from "./outbox";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("Outbox", () => {
  it("keeps only the latest change per item", () => {
    const box = new Outbox("lab_1", memoryStorage());
    box.put("value", "f1", { value: "1", calculated: false });
    box.put("value", "f1", { value: "12", calculated: false });
    box.put("done", "s1", { done: true });
    expect(box.size).toBe(2);
    expect(box.values()).toEqual({ f1: { value: "12", calculated: false } });
    expect(box.doneSteps()).toEqual({ s1: true });
  });

  it("forgets an entry once the server has it, but not a newer edit", () => {
    const box = new Outbox("lab_1", memoryStorage());
    const first = box.put("value", "f1", { value: "1", calculated: false });
    box.put("value", "f1", { value: "2", calculated: false });
    box.settle(first);
    expect(box.values().f1?.value).toBe("2");
    const latest = box.entries()["value:f1"];
    if (latest) box.settle(latest);
    expect(box.size).toBe(0);
  });

  it("survives a reload through storage", () => {
    const storage = memoryStorage();
    new Outbox("lab_1", storage).put("confirm", "f9", { confirmed: true });
    const reloaded = new Outbox("lab_1", storage);
    expect(reloaded.confirmations()).toEqual({ f9: true });
    // New versions keep counting up after a reload.
    const next = reloaded.put("confirm", "f9", { confirmed: false });
    expect(next.version).toBeGreaterThan(1);
  });

  it("keeps labs apart and clears storage when empty", () => {
    const storage = memoryStorage();
    const a = new Outbox("lab_a", storage);
    const entry = a.put("done", "s1", { done: true });
    expect(new Outbox("lab_b", storage).size).toBe(0);
    a.settle(entry);
    expect(storage.data.size).toBe(0);
  });

  it("notifies subscribers and keeps a stable snapshot between changes", () => {
    const box = new Outbox("lab_1", memoryStorage());
    let calls = 0;
    box.subscribe(() => calls++);
    const before = box.entries();
    expect(box.entries()).toBe(before);
    box.put("done", "s1", { done: true });
    expect(calls).toBe(1);
    expect(box.entries()).not.toBe(before);
  });
});
