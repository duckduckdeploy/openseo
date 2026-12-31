import { and, eq } from "drizzle-orm";
import { dataDb, type schema } from "../db";

const HEARTBEAT_MS = 30_000;

type RunTable = typeof schema.rankRuns | typeof schema.aiRuns | typeof schema.geoGrids;

/**
 * Touches a running run every 30 seconds, also while one slow paid call is all it is waiting for, so
 * a silent one was interrupted (see resume.ts). Returns the function that stops it.
 */
export function beat(table: RunTable, id: string, attempts: number): () => void {
  const timer = setInterval(() => {
    void dataDb
      .update(table)
      .set({ heartbeatAt: new Date() })
      .where(and(eq(table.id, id), eq(table.status, "running"), eq(table.attempts, attempts)))
      .catch(() => {});
  }, HEARTBEAT_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/** Whether this worker still owns the run: not cancelled or failed, nor resumed by another worker. */
export async function stillRunning(table: RunTable, id: string, attempts: number): Promise<boolean> {
  const [row] = await dataDb.select({ status: table.status, attempts: table.attempts }).from(table).where(eq(table.id, id));
  return row?.status === "running" && row.attempts === attempts;
}

export async function resumedElsewhere(table: RunTable, id: string, attempts: number): Promise<boolean> {
  const [row] = await dataDb.select({ attempts: table.attempts }).from(table).where(eq(table.id, id));
  return row !== undefined && row.attempts !== attempts;
}
