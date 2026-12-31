import { MODEL_CATALOG } from "@openseo/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { dataDb, schema } from "../src/db";
import { cached, chatCeilingUsd, getYep, monthSpend } from "../src/lib/yep";
import { processRankRun } from "../src/services/rank";
import { readyUser } from "./client";
import { harness } from "./harness";

async function settled(userId: string, total: number) {
  // Usage rows are written just after each call returns.
  for (let i = 0; i < 50 && (await monthSpend(userId)) < total - 1e-9; i++) await new Promise((r) => setTimeout(r, 10));
}

describe("monthly budget", () => {
  it("refuses paid lookups once the month's spend reaches the limit", async () => {
    const { api, project, userId } = await readyUser();
    // Its three parts ($0.08, $0.04, $0.02) run together and each reserves its price, so the last
    // one starts at $0.12: under this limit, then the month is over it.
    await api.ok("PUT", "/settings/budget", { monthlyBudgetUsd: 0.13 });
    await api.ok("POST", `/projects/${project.id}/lookups/domain_overview`, { domain: "a.com" }); // $0.14
    await settled(userId, 0.14);

    const before = harness.fake.requests.length;
    const res = await api.post(`/projects/${project.id}/lookups/backlinks_summary`, { target: "a.com" });
    expect(res.status).toBe(402);
    expect(res.body.error).toMatchObject({ code: "budget_reached" });
    expect(harness.fake.requests.length).toBe(before);

    // Free things keep working: cached results, dry runs and the balance.
    expect((await api.ok("POST", `/projects/${project.id}/lookups/domain_overview`, { domain: "a.com" })).cached).toBe(true);
    expect((await api.ok("POST", `/projects/${project.id}/lookups/backlinks_summary?dryRun=1`, { target: "a.com" })).dryRun).toBe(true);
    expect((await api.ok("GET", "/balance")).balanceUsd).toBe(5);
  });

  it("sees spend made by other clients of the same user while a client is in use", async () => {
    const { userId, api } = await readyUser();
    await api.ok("PUT", "/settings/budget", { monthlyBudgetUsd: 0.1 });
    // Two clients created together, as two overlapping runs would be.
    const first = await getYep({ userId, feature: "test" });
    const second = await getYep({ userId, feature: "test" });

    await first.domain.overview({ domain: "a.com" }); // $0.08
    await settled(userId, 0.08);
    await second.domain.whois({ domain: "a.com" }); // $0.02, total $0.10
    await settled(userId, 0.1);

    // The second client spent only $0.02 itself, but the month has reached the limit.
    await expect(second.domain.whois({ domain: "a.com" })).rejects.toMatchObject({ code: "budget_reached" });
    await expect(first.domain.whois({ domain: "a.com" })).rejects.toMatchObject({ code: "budget_reached" });
    // Free calls stay available.
    await expect(second.account.balance()).resolves.toMatchObject({ costUsd: 0 });
  });

  it("counts calls in flight, so calls made together cannot all pass the limit", async () => {
    const { userId, api } = await readyUser();
    await api.ok("PUT", "/settings/budget", { monthlyBudgetUsd: 0.1 });
    const yep = await getYep({ userId, feature: "test" });
    const before = harness.fake.requests.length;
    // $0.08 each. The first reserves its price before any of them has a usage row, so the second
    // still fits ($0.08 < $0.10) and the third sees $0.16 and is refused.
    const results = await Promise.allSettled([1, 2, 3].map(() => yep.domain.overview({ domain: "a.com" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason)).toMatchObject([{ code: "budget_reached" }]);
    expect(harness.fake.requests.length - before).toBe(2);
  });

  it("pays once when the same lookup is made twice at the same time", async () => {
    const { api, project } = await readyUser();
    const before = harness.fake.requests.length;
    const [first, second] = await Promise.all([
      api.ok("POST", `/projects/${project.id}/lookups/domain_overview`, { domain: "same.com" }),
      api.ok("POST", `/projects/${project.id}/lookups/domain_overview`, { domain: "same.com" }),
    ]);
    const paid = harness.fake.requests.length - before;
    expect(paid).toBeGreaterThan(0);
    // Only one of them called HybridAPI and was charged; the other shared its result.
    expect([first.cached, second.cached].sort()).toEqual([false, true]);
    expect(first.data).toEqual(second.data);
    await api.ok("POST", `/projects/${project.id}/lookups/domain_overview`, { domain: "other.com" });
    expect(harness.fake.requests.length - before).toBe(2 * paid);
  });

  it("stops a background rank run at the limit instead of finishing it", async () => {
    const { api, project, userId } = await readyUser();
    const tracker = await api.ok("POST", `/projects/${project.id}/trackers`, {
      domain: "acme.com",
      locationCode: 2840,
      locationName: "United States",
      schedule: "manual",
      keywords: Array.from({ length: 30 }, (_, i) => `budget keyword ${i}`),
    });
    await api.ok("PUT", "/settings/budget", { monthlyBudgetUsd: 0.25 });
    const run = await api.ok("POST", `/trackers/${tracker.id}/runs`);
    await processRankRun(run.id);

    const [stored] = await dataDb.select().from(schema.rankRuns).where(eq(schema.rankRuns.id, run.id));
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toMatch(/spending limit/);
    // Checks already in flight (four at a time, $0.10 each) may complete, so the month ends a little over.
    await settled(userId, 0.25);
    const spent = await monthSpend(userId);
    expect(spent).toBeGreaterThanOrEqual(0.25);
    expect(spent).toBeLessThan(0.25 + 4 * 0.1 + 1e-9);
    expect(stored?.done).toBeLessThan(30);
  });
});

describe("paid data", () => {
  it("is returned and cached without NUL characters, and survives a failed cache write", async () => {
    const { userId } = await readyUser();
    const dirty = await cached(userId, "nul", { a: 1 }, 60, false, async () => ({ data: { title: "a\u0000b" }, costUsd: 0.01 }));
    expect(dirty).toMatchObject({ cached: false, costUsd: 0.01 });
    expect(await cached(userId, "nul", { a: 1 }, 60, false, async () => ({ data: { title: "paid again" }, costUsd: 0.01 }))).toMatchObject({ cached: true, data: { title: "ab" } });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const insert = vi.spyOn(dataDb, "insert").mockReturnValue({ values: () => ({ onConflictDoUpdate: () => Promise.reject(new Error("disk full")) }) } as never);
    try {
      expect(await cached(userId, "full", {}, 60, false, async () => ({ data: 1, costUsd: 0.01 }))).toMatchObject({ data: 1, costUsd: 0.01 });
      expect(warn).toHaveBeenCalled();
    } finally {
      insert.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("Google searches with operators", () => {
  it("are estimated, logged and capped at HybridAPI's higher price", async () => {
    const { userId, api, project } = await readyUser();
    const lookup = `/projects/${project.id}/lookups/serp`;
    const body = { query: "site:acme.com pricing", depth: 20, time: "week", sortByDate: true };
    expect((await api.ok("POST", `${lookup}?dryRun=1`, body)).estimate).toMatchObject({ min: 0.06, max: 0.06 });
    expect((await api.post(`${lookup}?maxCostUsd=0.05`, body)).body.error?.code).toBe("cost_ceiling_exceeded");
    expect(await api.ok("POST", lookup, body)).toMatchObject({ costUsd: 0.06 });
    expect(harness.fake.requests.at(-1)?.body).toMatchObject({ query: body.query, time: "week", sort_by_date: true });
    await expect.poll(() => monthSpend(userId)).toBeCloseTo(0.06, 5);

    const tracker = await api.ok("POST", `/projects/${project.id}/trackers`, { domain: "acme.com", locationCode: 2840, locationName: "United States", depth: 20, keywords: ["shoes", "site:acme.com shoes"] });
    expect(await api.ok("GET", `/trackers/${tracker.id}`)).toMatchObject({ keywordCount: 2, estimate: { checks: 2, max: 0.08 } });
    const listed = await api.ok("GET", `/projects/${project.id}/trackers`);
    expect(listed[0]).toMatchObject({ keywordCount: 2, estimate: { max: 0.08 } });
    expect((await api.post(`/trackers/${tracker.id}/runs`, { maxCostUsd: 0.05 })).body.error?.code).toBe("cost_ceiling_exceeded");
  });
});

describe("chat price ceiling", () => {
  it("is reserved while a chat runs, so expensive chats made together cannot all pass the limit", async () => {
    const { userId, api } = await readyUser();
    const model = MODEL_CATALOG.find((m) => m.outputPerM !== null && m.outputPerM > 10)!;
    const params = { model: model.id, messages: [{ role: "user" as const, content: "hi" }], maxTokens: 4000 };
    await api.ok("PUT", "/settings/budget", { monthlyBudgetUsd: Math.max(0.01, Math.floor(chatCeilingUsd(params)! * 100) / 100) });
    const yep = await getYep({ userId, feature: "test" });
    const results = await Promise.allSettled([1, 2, 3].map(() => yep.ai.chat(params)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });


  it("prices the longest answer allowed at the model's listed rates", () => {
    const model = MODEL_CATALOG.find((m) => m.outputPerM !== null && m.outputPerM > 10)!;
    const ceiling = chatCeilingUsd({ model: model.id, messages: [], maxTokens: 1500 })!;
    expect(ceiling).toBeCloseTo((1500 * model.outputPerM!) / 1_000_000, 4);
    expect(chatCeilingUsd({ model: model.id, messages: [] })).toBeUndefined();
    expect(chatCeilingUsd({ model: "nobody/unknown", messages: [], maxTokens: 1500 })).toBeUndefined();
  });
});
