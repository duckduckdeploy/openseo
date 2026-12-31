import { and, eq, gte, lt, sql } from "drizzle-orm";
import { dataDb, schema } from "../db";
import { dispatch } from "../jobs/dispatch";
import type { JobMap } from "../jobs/queue";
import { failAiRun } from "./ai";
import { failAudit } from "./audit";
import { failGrid } from "./geogrid";
import { failRankRun } from "./rank";

/** How long a run's heartbeat may be silent before its worker is taken to be gone. */
const STALE_AFTER = sql`interval '2 minutes'`;
/** Restarts after an interruption before the run is failed instead. */
const MAX_RESTARTS = 2;

const RUNS = [
  // An audit crawls again from the start: the crawl is free, and paid rendering keeps counting against its cap.
  { table: schema.audits, reset: { phase: null, pagesCrawled: 0, startedAt: null }, job: "audit.run", data: (id: string) => ({ auditId: id }), fail: failAudit },
  // The others carry on from the checks, answers or points already stored, which are paid for.
  { table: schema.rankRuns, reset: {}, job: "rank.run", data: (id: string) => ({ runId: id }), fail: failRankRun },
  { table: schema.aiRuns, reset: {}, job: "ai.run", data: (id: string) => ({ runId: id }), fail: failAiRun },
  { table: schema.geoGrids, reset: {}, job: "geogrid.run", data: (id: string) => ({ gridId: id }), fail: failGrid },
] as const;

/**
 * Puts back in the queue every run whose heartbeat stopped because its worker was restarted (a
 * deploy) or crashed. After MAX_RESTARTS it fails instead. Returns how many were restarted.
 */
export async function resumeInterruptedRuns(): Promise<number> {
  let resumed = 0;
  for (const { table, reset, job, data, fail } of RUNS) {
    const stale = and(eq(table.status, "running"), lt(sql`coalesce(${table.heartbeatAt}, ${table.createdAt})`, sql`now() - ${STALE_AFTER}`));
    await dataDb
      .update(table)
      .set({ status: "failed", error: "Interrupted more than once; start it again", finishedAt: new Date() })
      .where(and(stale, gte(table.attempts, MAX_RESTARTS)));
    const requeued = await dataDb
      .update(table)
      .set({ status: "queued", attempts: sql`${table.attempts} + 1`, heartbeatAt: null, ...reset } as never)
      .where(stale)
      .returning({ id: table.id });
    for (const { id } of requeued) await dispatch(job, data(id) as JobMap[typeof job], (message) => fail(id, message)).catch(() => {});
    resumed += requeued.length;
  }
  return resumed;
}
