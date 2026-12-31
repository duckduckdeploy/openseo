import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { dataDb, schema } from "../src/db";
import { processAiRun } from "../src/services/ai";
import { processGrid } from "../src/services/geogrid";
import { processRankRun } from "../src/services/rank";
import { resumeInterruptedRuns } from "../src/services/resume";
import { readyUser } from "./client";
import { harness } from "./harness";

/** Makes a finished run look cut off part way: its worker went quiet with some results stored. */
const cutOff = (table: "rank_runs" | "ai_runs" | "geo_grids", id: string, attempts = 0) =>
  dataDb.execute(sql`update ${sql.identifier(table)} set status = 'running', finished_at = null, attempts = ${attempts}, heartbeat_at = now() - interval '5 minutes' where id = ${id}`);

const callsSince = (before: number, path: string) => harness.fake.requests.slice(before).filter((r) => r.path === path);

describe("interrupted runs", () => {
  it("a rank check carries on with the keywords it is missing", async () => {
    const { api, project } = await readyUser();
    const tracker = await api.ok("POST", `/projects/${project.id}/trackers`, { domain: "acme.com", locationCode: 2840, locationName: "United States", depth: 20, keywords: ["one", "two", "three"] });
    const run = await api.ok("POST", `/trackers/${tracker.id}/runs`);
    await processRankRun(run.id);
    const [lost] = await dataDb.select().from(schema.rankResults).where(eq(schema.rankResults.runId, run.id));
    await dataDb.delete(schema.rankResults).where(eq(schema.rankResults.id, lost!.id));
    await dataDb.update(schema.rankRuns).set({ costUsd: 0.04 }).where(eq(schema.rankRuns.id, run.id));
    await cutOff("rank_runs", run.id);

    harness.enqueued.length = 0;
    expect(await resumeInterruptedRuns()).toBe(1);
    expect(harness.enqueued).toEqual([{ name: "rank.run", data: { runId: run.id } }]);
    const before = harness.fake.requests.length;
    await processRankRun(run.id);
    expect(callsSince(before, "/v1/serp/google")).toHaveLength(1);
    expect(await api.ok("GET", `/rank-runs/${run.id}`)).toMatchObject({ status: "completed", total: 3, done: 3, failed: 0, costUsd: 0.06, attempts: 1 });
    expect(await dataDb.select().from(schema.rankResults).where(eq(schema.rankResults.runId, run.id))).toHaveLength(3);
  });

  it("fails after a third interruption, and leaves live and finished runs alone", async () => {
    const { api, project } = await readyUser();
    const tracker = await api.ok("POST", `/projects/${project.id}/trackers`, { domain: "acme.com", locationCode: 2840, locationName: "United States", keywords: ["one"] });
    const run = await api.ok("POST", `/trackers/${tracker.id}/runs`);
    await processRankRun(run.id);
    expect(await resumeInterruptedRuns()).toBe(0);
    await cutOff("rank_runs", run.id);
    await dataDb.update(schema.rankRuns).set({ heartbeatAt: new Date() }).where(eq(schema.rankRuns.id, run.id));
    expect(await resumeInterruptedRuns()).toBe(0);
    await cutOff("rank_runs", run.id, 2);
    expect(await resumeInterruptedRuns()).toBe(0);
    expect(await api.ok("GET", `/rank-runs/${run.id}`)).toMatchObject({ status: "failed", error: "Interrupted more than once; start it again" });
  });

  it("an AI visibility run keeps its answers and its spending cap", async () => {
    const { project } = await readyUser();
    await dataDb.insert(schema.aiSettings).values({ projectId: project.id, brand: "Acme", models: ["openai/gpt-5.5", "google/gemini-3.5-flash"], webSearch: false, schedule: "manual" });
    await dataDb.insert(schema.aiPrompts).values([{ projectId: project.id, prompt: "best plumber" }, { projectId: project.id, prompt: "drain help" }]);
    const [run] = await dataDb.insert(schema.aiRuns).values({ projectId: project.id, trigger: "manual" }).returning();
    await processAiRun(run!.id);
    const answers = await dataDb.select().from(schema.aiAnswers).where(eq(schema.aiAnswers.runId, run!.id));
    expect(answers).toHaveLength(4);
    for (const answer of answers.slice(0, 2)) await dataDb.delete(schema.aiAnswers).where(eq(schema.aiAnswers.id, answer.id));
    await cutOff("ai_runs", run!.id);
    // What was spent before the interruption still counts: the cap has no room left.
    await dataDb.update(schema.aiRuns).set({ maxCostUsd: 0.05, costUsd: 0.05 }).where(eq(schema.aiRuns.id, run!.id));
    await resumeInterruptedRuns();
    let before = harness.fake.requests.length;
    await processAiRun(run!.id);
    expect(callsSince(before, "/v1/ai/chat")).toHaveLength(0);

    await cutOff("ai_runs", run!.id);
    await dataDb.update(schema.aiRuns).set({ maxCostUsd: null }).where(eq(schema.aiRuns.id, run!.id));
    await resumeInterruptedRuns();
    before = harness.fake.requests.length;
    await processAiRun(run!.id);
    expect(callsSince(before, "/v1/ai/chat")).toHaveLength(2);
    const [done] = await dataDb.select().from(schema.aiRuns).where(eq(schema.aiRuns.id, run!.id));
    expect(done).toMatchObject({ status: "completed", total: 4, done: 4 });
  });

  it("a geo-grid only searches from the points it is missing", async () => {
    const { project } = await readyUser();
    const [grid] = await dataDb
      .insert(schema.geoGrids)
      .values({ projectId: project.id, keyword: "plumber", placeId: "place_1", placeName: "Acme", centerLat: 30.2, centerLng: -97.7, size: 3, spacingM: 1000 })
      .returning();
    await processGrid(grid!.id);
    await dataDb.delete(schema.geoGridPoints).where(sql`${schema.geoGridPoints.gridId} = ${grid!.id} and ${schema.geoGridPoints.row} = 0`);
    await cutOff("geo_grids", grid!.id);
    await resumeInterruptedRuns();
    const before = harness.fake.requests.length;
    await processGrid(grid!.id);
    expect(callsSince(before, "/v1/maps/search")).toHaveLength(3);
    const [done] = await dataDb.select().from(schema.geoGrids).where(eq(schema.geoGrids.id, grid!.id));
    expect(done).toMatchObject({ status: "completed", done: 9 });
  });
});
