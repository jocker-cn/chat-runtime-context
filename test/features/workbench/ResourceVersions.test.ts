import { describe, expect, it } from "vitest";
import { ResourceVersions, targetKey } from "../../../src/features/workbench";

type Snapshot = { type: string; text: string };

describe("resource version identity", () => {
  it("ignores reading positions, keeps old revisions and separates resource types", () => {
    const versions = new ResourceVersions<Snapshot>();
    const chart = { type: "chart", text: "one" };
    const first = versions.capture("message", "v1", chart);
    const selected = { ...first, at: { point: 8 } };
    expect(targetKey(selected)).toBe(targetKey(first));
    expect(versions.lookup(selected)).toBe(chart);
    expect(versions.capture("message", "v1", chart)).toBe(first);
    const next = versions.capture("message", "v2", { ...chart, text: "two" });
    const reply = versions.capture("message", "v1", { type: "reply", text: "one" });
    expect(next.id).toBe(first.id);
    expect(targetKey(next)).not.toBe(targetKey(first));
    expect(versions.lookup(first)).toBe(chart);
    expect(versions.lookup({ ...first, type: "reply" })).toBeUndefined();
    expect([...versions.latest()].map(({ target }) => target)).toEqual([next, reply]);
  });

  it("keeps snapshots local to one host", () => {
    const first = new ResourceVersions<Snapshot>();
    const second = new ResourceVersions<Snapshot>();
    const target = first.capture("item", "v1", { type: "data", text: "first" });
    expect(second.lookup(target)).toBeUndefined();
    const other = second.capture("item", "v1", { type: "data", text: "second" });
    expect(second.lookup(other)?.text).toBe("second");
    expect(first.lookup(target)?.text).toBe("first");
  });
});
