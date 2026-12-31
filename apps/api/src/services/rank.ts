import { serpResultHost } from "@openseo/shared";
import { estimateCost, type GoogleSerpData } from "@openseo/yepapi";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { dataDb, db, schema } from "../db";
import { track } from "../lib/analytics";
import type { Device, SerpCompetitor } from "../db/schema";
import { hostMatches } from "../lib/domain";
import { conflict, isUniqueViolation, notFound, runInProgress } from "../lib/errors";
import { mapLimit } from "../lib/pool";
import { serpFeatures } from "../lib/serp";
import { errorMessage, getYep, isFatalForRun } from "../lib/yep";
import { beat, resumedElsewhere, stillRunning } from "./heartbeat";

type Tracker = typeof schema.rankTrackers.$inferSelect;

export async function requireTracker(userId: string, trackerId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(trackerId)) throw notFound("Tracker");
  const [row] = await dataDb
    .select({ tracker: schema.rankTrackers, project: schema.projects })
    .from(schema.rankTrackers)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.rankTrackers.projectId))
    .where(and(eq(schema.rankTrackers.id, trackerId), eq(schema.projects.userId, userId)))
    .limit(1);
  if (!row) throw notFound("Tracker");
  return row;
}

/**
 * Each keyword and device is one check of the tracker's depth: $0.02 (top 20), $0.05 (top 50) or
 * $0.10 (top 100), and three times that for a keyword with an operator such as site:.
 */
export function estimateRun(tracker: Pick<Tracker, "devices" | "depth">, keywords: string[]) {
  const once = keywords.reduce((total, query) => total + estimateCost("/v1/serp/google", { query, depth: tracker.depth }).min, 0);
  const cost = Math.round(once * tracker.devices.length * 100) / 100;
  return { checks: keywords.length * tracker.devices.length, min: cost, max: cost };
}

export type ParsedSerp = {
  position: number | null;
  url: string | null;
  title: string | null;
  checkedDepth: number;
  features: string[];
  ownedFeatures: string[];
  inLocalPack: boolean | null;
  competitors: SerpCompetitor[];
};

// Positions are counted among organic results only, so SERP features do not shift the rank.
export function parseSerp(data: GoogleSerpData, domain: string, requestedDepth: number): ParsedSerp {
  const organic = data.results.filter((r) => r.type === "organic");
  // The site comes from the URL, or, for Google goto links, from HybridAPI's domain, the breadcrumb or
  // the site name. A result whose site cannot be told keeps its place but is nobody's.
  const ranked = organic.map((r, index) => ({ ...r, rank: index + 1, host: serpResultHost(r) }));
  const own = ranked.find((r) => hostMatches(r.host, domain));
  // An AI Overview counts as owned when it cites the domain (its sources, not its empty url).
  const { features, ownedFeatures } = serpFeatures(data, domain);
  const hasLocalPack = features.includes("localPack");
  return {
    position: own?.rank ?? null,
    url: own?.url ?? null,
    title: own?.title ?? null,
    checkedDepth: requestedDepth,
    features,
    ownedFeatures,
    inLocalPack: hasLocalPack ? ownedFeatures.includes("localPack") : null,
    competitors: ranked
      .filter((r) => r.host && !hostMatches(r.host, domain))
      .slice(0, 10)
      .map((r) => ({ position: r.rank, domain: r.host as string, url: r.url, title: r.title })),
  };
}

/** Keywords removed from a tracker stay in the table for their history; these are the ones still tracked. */
const isTracked = (trackerId: string) => and(eq(schema.rankKeywords.trackerId, trackerId), isNull(schema.rankKeywords.removedAt));

export async function activeKeywords(trackerId: string): Promise<string[]> {
  const rows = await dataDb.select({ keyword: schema.rankKeywords.keyword }).from(schema.rankKeywords).where(isTracked(trackerId));
  return rows.map((row) => row.keyword);
}

export async function startRankRun(trackerId: string, trigger: "manual" | "schedule" | "api") {
  if (!(await activeKeywords(trackerId)).length) throw conflict("Add at least one keyword before running a check");
  try {
    const [run] = await dataDb.insert(schema.rankRuns).values({ trackerId, trigger }).returning();
    return run as typeof schema.rankRuns.$inferSelect;
  } catch (error) {
    // The partial unique index allows one queued or running run per tracker.
    if (isUniqueViolation(error)) throw runInProgress("A check is already running for this tracker");
    throw error;
  }
}

/** Marks a queued or running check failed; a finished or cancelled one is left as it is. */
export async function failRankRun(runId: string, message: string) {
  await dataDb
    .update(schema.rankRuns)
    .set({ status: "failed", error: message, finishedAt: new Date() })
    .where(and(eq(schema.rankRuns.id, runId), inArray(schema.rankRuns.status, ["queued", "running"])));
}

export async function processRankRun(runId: string) {
  const [run] = await dataDb.select().from(schema.rankRuns).where(eq(schema.rankRuns.id, runId)).limit(1);
  if (!run || run.status !== "queued") return;
  const [row] = await dataDb
    .select({ tracker: schema.rankTrackers, userId: schema.projects.userId })
    .from(schema.rankTrackers)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.rankTrackers.projectId))
    .where(eq(schema.rankTrackers.id, run.trackerId))
    .limit(1);
  // The tracker was deleted after the run was queued (its runs normally go with it).
  if (!row) return failRankRun(runId, "The tracker no longer exists");
  const { tracker, userId } = row;
  const keywords = await dataDb.select().from(schema.rankKeywords).where(isTracked(tracker.id));
  // A run resumed after an interruption goes on from the checks it has: they are paid for.
  const stored = await dataDb
    .select({ keywordId: schema.rankResults.keywordId, device: schema.rankResults.device, error: schema.rankResults.error })
    .from(schema.rankResults)
    .where(eq(schema.rankResults.runId, runId));
  const have = new Set(stored.map((result) => `${result.keywordId}:${result.device}`));
  const checks = keywords.flatMap((keyword) => tracker.devices.map((device) => ({ keyword, device }))).filter(({ keyword, device }) => !have.has(`${keyword.id}:${device}`));
  const total = stored.length + checks.length;

  // Claimed only while still queued, so a cancel that lands first is not overwritten.
  const now = new Date();
  const [claimed] = await dataDb
    .update(schema.rankRuns)
    .set({ status: "running", startedAt: run.startedAt ?? now, heartbeatAt: now, total, done: stored.length, failed: stored.filter((result) => result.error).length })
    .where(and(eq(schema.rankRuns.id, runId), eq(schema.rankRuns.status, "queued")))
    .returning({ id: schema.rankRuns.id });
  if (!claimed) return;

  // The schedule is not touched here: the scheduler advanced it when it claimed the run.
  const finish = async (status: "completed" | "failed" | "cancelled", error?: string) => {
    await dataDb
      .update(schema.rankRuns)
      .set({ status, error: error ?? null, finishedAt: new Date() })
      .where(and(eq(schema.rankRuns.id, runId), inArray(schema.rankRuns.status, ["queued", "running"])));
    track(userId, "rank_check_finished", { project_id: tracker.projectId, tracker_id: tracker.id, status, checks: total, error: error ?? null });
  };

  let yep: Awaited<ReturnType<typeof getYep>>;
  try {
    yep = await getYep({ userId, projectId: tracker.projectId, feature: "rank_tracking" });
  } catch (error) {
    return finish("failed", errorMessage(error));
  }

  const where =
    tracker.latitude != null && tracker.longitude != null
      ? { coordinates: { latitude: tracker.latitude, longitude: tracker.longitude } }
      : tracker.locationCode != null
        ? { location_code: tracker.locationCode }
        : { location_name: tracker.locationName };

  // A bad key or an empty balance fails every check the same way; stop instead of repeating it.
  let fatal: string | null = null;
  let cancelled = false;
  const stopBeating = beat(schema.rankRuns, runId, run.attempts);

  try {
  await mapLimit(checks, 4, async ({ keyword, device }, index) => {
    if (fatal || cancelled) return;
    if (index % 10 === 0) {
      // Cancelled, or failed by cleanup: either way nothing more is spent on it.
      if (!(await stillRunning(schema.rankRuns, runId, run.attempts))) {
        cancelled = true;
        return;
      }
    }
    // Re-checked after the awaits above, so a worker does not start a paid call once the run stopped.
    if (fatal || cancelled) return;
    const base = { runId, trackerId: tracker.id, keywordId: keyword.id, device: device as Device };
    // Set once the check is paid for, so its cost is recorded even if storing the result fails.
    let paid = 0;
    try {
      const res = await yep.serp.google({
        query: keyword.keyword,
        // The tracker's whole depth, never stopping at the site: positions beyond it and the full
        // competitor picture are part of what a rank tracker records.
        depth: tracker.depth,
        device,
        language: tracker.language,
        ...where,
      });
      paid = res.costUsd;
      const parsed = parseSerp(res.data, tracker.domain, tracker.depth);
      await dataDb.insert(schema.rankResults).values({ ...base, ...parsed, costUsd: res.costUsd });
      await dataDb
        .update(schema.rankRuns)
        .set({ done: sql`${schema.rankRuns.done} + 1`, heartbeatAt: new Date(), costUsd: sql`round((${schema.rankRuns.costUsd} + ${res.costUsd})::numeric, 4)::float8` })
        .where(eq(schema.rankRuns.id, runId));
    } catch (error) {
      if (isFatalForRun(error)) fatal = errorMessage(error);
      await dataDb.insert(schema.rankResults).values({ ...base, checkedDepth: 0, error: errorMessage(error) });
      await dataDb
        .update(schema.rankRuns)
        .set({
          done: sql`${schema.rankRuns.done} + 1`,
          failed: sql`${schema.rankRuns.failed} + 1`,
          heartbeatAt: new Date(),
          costUsd: sql`round((${schema.rankRuns.costUsd} + ${paid})::numeric, 4)::float8`,
        })
        .where(eq(schema.rankRuns.id, runId));
    }
  });
  } catch (error) {
    // A storage error mid-run: stop the other workers, then record it instead of leaving the run
    // "running" and the tracker blocked.
    fatal = `Stopped by an internal error: ${errorMessage(error)}`;
    return finish("failed", fatal);
  } finally {
    stopBeating();
  }

  // Resumed by another worker meanwhile: the run is that one's to finish.
  if (cancelled && (await resumedElsewhere(schema.rankRuns, runId, run.attempts))) return;
  if (cancelled) return finish("cancelled");
  if (fatal) return finish("failed", fatal);
  return finish("completed");
}

type ResultRow = typeof schema.rankResults.$inferSelect;

/** Latest position per keyword, change against the previous run, and a short history for the matrix. */
export async function trackerResults(trackerId: string, device: Device, historyRuns = 12) {
  const runs = await dataDb
    .select({ id: schema.rankRuns.id, finishedAt: schema.rankRuns.finishedAt, costUsd: schema.rankRuns.costUsd })
    .from(schema.rankRuns)
    .where(and(eq(schema.rankRuns.trackerId, trackerId), eq(schema.rankRuns.status, "completed")))
    .orderBy(desc(schema.rankRuns.createdAt))
    .limit(historyRuns);
  const keywords = await dataDb
    .select()
    .from(schema.rankKeywords)
    .where(isTracked(trackerId))
    .orderBy(desc(schema.rankKeywords.pinned), schema.rankKeywords.keyword);
  const results = runs.length
    ? await dataDb
        .select()
        .from(schema.rankResults)
        .where(and(inArray(schema.rankResults.runId, runs.map((r) => r.id)), eq(schema.rankResults.device, device)))
    : [];
  const byKey = new Map<string, ResultRow>();
  for (const r of results) byKey.set(`${r.runId}:${r.keywordId}`, r);

  const [latestRun, previousRun] = runs;
  const rows = keywords.map((keyword) => {
    const latest = latestRun ? byKey.get(`${latestRun.id}:${keyword.id}`) : undefined;
    const previous = previousRun ? byKey.get(`${previousRun.id}:${keyword.id}`) : undefined;
    // Only runs that checked this keyword: runs from before it was added, and failed checks, are
    // left out, so a null in the history always means "not found within the depth".
    const history = runs
      .map((run) => byKey.get(`${run.id}:${keyword.id}`))
      .filter((r): r is ResultRow => r != null && !r.error)
      .map((r) => r.position ?? null)
      .reverse();
    // Positive change = moved up. Entering or leaving the tracked depth is reported separately.
    const change = latest?.position != null && previous?.position != null ? previous.position - latest.position : null;
    const found = history.filter((p): p is number => p != null);
    return {
      id: keyword.id,
      keyword: keyword.keyword,
      pinned: keyword.pinned,
      tags: keyword.tags,
      position: latest?.position ?? null,
      previousPosition: previous?.position ?? null,
      change,
      status: !latest ? "pending" : latest.error ? "error" : latest.position == null ? "not_found" : !previous ? "new" : previous.position == null ? "entered" : "tracked",
      url: latest?.url ?? null,
      checkedDepth: latest?.checkedDepth ?? null,
      features: latest?.features ?? [],
      ownedFeatures: latest?.ownedFeatures ?? [],
      inLocalPack: latest?.inLocalPack ?? null,
      error: latest?.error ?? null,
      best: found.length ? Math.min(...found) : null,
      history,
    };
  });

  const positions = rows.map((r) => r.position).filter((p): p is number => p != null);
  const bucket = (max: number, min = 1) => positions.filter((p) => p >= min && p <= max).length;
  return {
    runs: runs.map((r) => ({ id: r.id, finishedAt: r.finishedAt, costUsd: r.costUsd })).reverse(),
    summary: {
      keywords: rows.length,
      ranking: positions.length,
      averagePosition: positions.length ? Math.round((positions.reduce((a, b) => a + b, 0) / positions.length) * 10) / 10 : null,
      top3: bucket(3),
      top10: bucket(10),
      top20: bucket(20),
      improved: rows.filter((r) => (r.change ?? 0) > 0).length,
      declined: rows.filter((r) => (r.change ?? 0) < 0).length,
    },
    keywords: rows,
  };
}

/** Competing domains seen in the latest run's results, by how often they appear in the top 10. */
export async function trackerCompetitors(trackerId: string, device: Device) {
  const [latest] = await dataDb
    .select({ id: schema.rankRuns.id })
    .from(schema.rankRuns)
    .where(and(eq(schema.rankRuns.trackerId, trackerId), eq(schema.rankRuns.status, "completed")))
    .orderBy(desc(schema.rankRuns.createdAt))
    .limit(1);
  if (!latest) return [];
  const results = await dataDb
    .select({ competitors: schema.rankResults.competitors })
    .from(schema.rankResults)
    .where(and(eq(schema.rankResults.runId, latest.id), eq(schema.rankResults.device, device)));
  const stats = new Map<string, { keywords: number; top3: number; sum: number }>();
  for (const { competitors } of results) {
    const seen = new Set<string>();
    for (const c of competitors) {
      if (seen.has(c.domain)) continue;
      seen.add(c.domain);
      const s = stats.get(c.domain) ?? { keywords: 0, top3: 0, sum: 0 };
      s.keywords++;
      s.sum += c.position;
      if (c.position <= 3) s.top3++;
      stats.set(c.domain, s);
    }
  }
  return [...stats.entries()]
    .map(([domain, s]) => ({ domain, keywords: s.keywords, top3: s.top3, averagePosition: Math.round((s.sum / s.keywords) * 10) / 10 }))
    .sort((a, b) => b.keywords - a.keywords || a.averagePosition - b.averagePosition)
    .slice(0, 50);
}
