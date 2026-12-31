import { track } from "../lib/analytics";
import { AppError, notFound, parse } from "../lib/errors";
import { cached, getYep } from "../lib/yep";
import { type Estimate, lookupByName, type Market, type RunPart } from "./lookups";

export type LookupOptions = { refresh?: boolean; dryRun?: boolean; maxCostUsd?: number };

/**
 * Refuses a lookup whose worst-case price is above the ceiling. Lookups with no upper price
 * (token-priced AI) are refused only when their minimum is above it; they receive the ceiling
 * in `run` and stop calling once it would be crossed.
 */
export function assertWithinCeiling(estimate: Estimate, maxCostUsd: number | undefined) {
  if (maxCostUsd == null) return;
  const worst = estimate.max ?? estimate.min;
  if (worst > maxCostUsd) {
    const amount = estimate.max == null ? `at least $${worst.toFixed(2)}` : `up to $${worst.toFixed(2)}`;
    throw new AppError(
      400,
      "cost_ceiling_exceeded",
      `This would cost ${amount}, above the $${maxCostUsd.toFixed(2)} ceiling. Raise max_cost_usd or reduce the request.`,
      { estimate },
    );
  }
}

export async function runLookup(userId: string, project: Market, name: string, rawInput: unknown, options: LookupOptions = {}) {
  const lookup = lookupByName.get(name);
  if (!lookup) throw notFound(`Lookup "${name}"`);
  const input = parse(lookup.input, rawInput ?? {});
  const estimate = lookup.estimate(input, project);
  if (options.dryRun) return { name, estimate, dryRun: true as const };

  // The project's market is part of the cache key because it fills in omitted location fields.
  const keyOf = (value: unknown) => ({ input: value, market: [project.locationCode, project.country, project.language] });
  const result = await cached(userId, name, keyOf(input), lookup.ttl, options.refresh ?? false, async () => {
    // Checked only when the lookup is about to pay: a cached answer is free under any ceiling.
    assertWithinCeiling(estimate, options.maxCostUsd);
    const yep = await getYep({ userId, projectId: project.id, feature: lookup.feature });
    const maxCostUsd = estimate.max == null ? options.maxCostUsd : undefined;
    // Parts share the cache of the tools they come from, so an audit does not buy again what the user
    // looked up there, and one that failed half way only pays for what was missing.
    const part: RunPart = (partName, rawPart) => {
      const inner = lookupByName.get(partName);
      if (!inner) throw new Error(`Unknown lookup ${partName}`);
      const partInput = parse(inner.input, rawPart);
      return cached(userId, partName, keyOf(partInput), inner.ttl, options.refresh ?? false, () => inner.run(yep, partInput, project, { part }));
    };
    return lookup.run(yep, input, project, { maxCostUsd, part });
  });
  // The website's free tools run as their own account (services/public-tools.ts): anonymous visitors.
  const publicTool = userId === "public-tools";
  const inProject = Boolean(project.id) && !project.id?.startsWith("tools");
  track(publicTool ? null : userId, publicTool ? "public_tool_run" : "lookup_run", {
    lookup: name,
    feature: lookup.feature,
    scope: publicTool ? "website" : inProject ? "project" : "tools",
    project_id: inProject ? project.id : null,
    country: project.country,
    cached: result.cached,
    refresh: options.refresh ?? false,
    cost_usd: result.costUsd,
  });
  return { name, estimate, ...result };
}
