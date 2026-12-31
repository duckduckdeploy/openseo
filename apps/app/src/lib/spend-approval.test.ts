import { describe, expect, it, vi } from "vitest";
import { spendApprovals, viewKey } from "./spend-approval";

describe("spend approval", () => {
  it("treats tabs and parameter order as the same view, and anything else as another", () => {
    const key = (query: string) => viewKey("/tools/backlinks", new URLSearchParams(query));
    expect(key("target=a.com&tab=anchors")).toBe(key("target=a.com"));
    expect(key("q=x&country=us")).toBe(key("country=us&q=x"));
    expect(key("q=x&country=de")).not.toBe(key("q=x&country=us"));
  });

  it("approves a submitted view as a whole", () => {
    const listener = vi.fn();
    const stop = spendApprovals.subscribe(listener);
    expect(spendApprovals.isApproved("submitted", "anything")).toBe(false);
    spendApprovals.approve("submitted");
    expect(spendApprovals.isApproved("submitted", "anything")).toBe(true);
    expect(spendApprovals.isApproved("other")).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it("lets cheap lookups run unasked, up to ten cents a view in all", () => {
    expect(spendApprovals.approveCheap("linked", [{ key: "serp", usd: 0.02 }, { key: "metrics", usd: 0.04 }])).toBe(true);
    expect(spendApprovals.isApproved("linked", "serp")).toBe(true);
    // The rest of the view is still asked for, also what follows from the cheap part.
    expect(spendApprovals.isApproved("linked", "authority")).toBe(false);
    expect(spendApprovals.approveCheap("linked", [{ key: "authority", usd: 0.2 }])).toBe(false);
    expect(spendApprovals.approveCheap("linked", [{ key: "more", usd: 0.04 }])).toBe(true);
    expect(spendApprovals.approveCheap("linked", [{ key: "last", usd: 0.01 }])).toBe(false);
  });
});
