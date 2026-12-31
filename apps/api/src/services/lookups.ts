import { cleanTarget, serpResultHost, sortLighthouseAudits, zDomain, zKeyword, zKeywords, zQuery, zTarget, zUrl } from "@openseo/shared";
import { estimateCost, type KeywordFilter, type YepApi } from "@openseo/yepapi";
import { z } from "zod";
import { cleanSources, resolveCitation } from "../lib/brand-analysis";
import { hostMatches, hostOf, toDomain } from "../lib/domain";
import { AppError, badRequest } from "../lib/errors";
import { buildGrid } from "../lib/geo";
import { locationInfo } from "../lib/locations";
import { mapLimit } from "../lib/pool";
import { normalizeSerp, serpFeatures } from "../lib/serp";
import { withUpstreamRetry } from "../lib/yep";
import { backlinkGap, type CompetitorRow, findings, keywordGapOpportunities, pickCompetitors, strikingDistance, topicWords } from "../lib/seo-audit";

/**
 * The market a lookup runs in: a project's, or one chosen for a standalone tool (id null).
 * Omitted location fields in a lookup's input fall back to it.
 */
export type Market = { id: string | null; locationCode: number; country: string; language: string };
type Project = Market;
export type Estimate = { min: number; max: number | null; formula?: string };
/** `partial`: some paid parts failed; the result is returned but not cached. */
type Result = { data: unknown; costUsd: number; partial?: boolean };

export type RunPart = (name: string, input: unknown) => Promise<Result>;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export type Lookup<S extends z.ZodObject = z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  feature: string;
  /** Seconds a result is reused for the same user and input. 0 = never cached. */
  ttl: number;
  input: S;
  estimate: (input: z.infer<S>, project: Project) => Estimate;
  /**
   * `maxCostUsd` is passed only to lookups without an upper price (estimate.max null), which must stay
   * under it while running. `part` runs another lookup for the same user and market through the cache:
   * what the user already bought is reused for free.
   */
  run: (yep: YepApi, input: z.infer<S>, project: Project, context: { maxCostUsd?: number; part: RunPart }) => Promise<Result>;
};

const HOUR = 3600;
const DAY = 24 * HOUR;

const locationCode = z.number().int().positive().optional().describe("HybridAPI location code. Defaults to the project's market.");
const language = z.string().min(2).max(10).optional().describe("Language code, e.g. en. Defaults to the project's language.");
const domain = zDomain().describe("Domain, e.g. example.com");
const target = zTarget().describe("Domain, subdomain, or a full URL for one exact page");
const limit = (max: number, fallback: number) => z.number().int().min(1).max(max).default(fallback);
const offset = z.number().int().min(0).max(20000).default(0);

const loc = (input: { locationCode?: number; language?: string }, project: Project) => ({
  location_code: input.locationCode ?? project.locationCode,
  language: input.language ?? project.language,
});

const sum = (...costs: number[]) => Math.round(costs.reduce((a, b) => a + b, 0) * 1e4) / 1e4;
const est = (e: { min: number; max: number | null; formula: string }): Estimate => e;
const addEstimates = (...parts: Estimate[]): Estimate => ({
  min: sum(...parts.map((p) => p.min)),
  max: parts.some((p) => p.max == null) ? null : sum(...parts.map((p) => p.max as number)),
});

function define<S extends z.ZodObject>(lookup: Lookup<S>): Lookup {
  return lookup as unknown as Lookup;
}

function keywordFilters(input: { minVolume?: number; maxDifficulty?: number; minWords?: number }): KeywordFilter[] | undefined {
  const filters: KeywordFilter[] = [];
  if (input.minVolume != null) filters.push({ field: "volume", op: ">=", value: input.minVolume });
  if (input.maxDifficulty != null) filters.push({ field: "difficulty", op: "<=", value: input.maxDifficulty });
  if (input.minWords != null) filters.push({ field: "words", op: ">=", value: input.minWords });
  return filters.length ? filters : undefined;
}

const MAPS_SEARCH_USD = 0.07;

export const lookups: Lookup[] = [
  // ── Keywords ──────────────────────────────────────────────────────────────
  define({
    name: "keyword_ideas",
    title: "Keyword ideas",
    description:
      "Keyword ideas for a seed keyword with volume, CPC, difficulty, intent and a 12-month trend. source=ideas returns topically relevant keywords; source=related returns searches related to the seed. Country-level data.",
    feature: "keyword_research",
    ttl: 7 * DAY,
    input: z.object({
      keyword: zKeyword(),
      source: z.enum(["ideas", "related"]).default("ideas"),
      limit: limit(1000, 150),
      includeClickstream: z.boolean().default(false).describe("Adds clickstream-based volume. Only with source=related; doubles the price."),
      minVolume: z.number().int().min(0).optional(),
      maxDifficulty: z.number().int().min(0).max(100).optional(),
      minWords: z.number().int().min(1).max(10).optional().describe("Minimum words in the keyword, for long-tail research"),
      locationCode,
      language,
    }),
    estimate: (i) =>
      i.source === "related"
        ? est(estimateCost("/v1/seo/keywords/related", { keyword: i.keyword, limit: i.limit, include_clickstream: i.includeClickstream }))
        : est(estimateCost("/v1/seo/keywords/ideas", { keyword: i.keyword, limit: i.limit })),
    run: async (yep, i, p) => {
      const base = { keyword: i.keyword, limit: i.limit, ...loc(i, p), filters: keywordFilters(i), sort: ["volume:desc"] };
      const res =
        i.source === "related"
          ? await yep.keywords.related({ ...base, include_clickstream: i.includeClickstream || undefined })
          : await yep.keywords.ideas(base);
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "keyword_metrics",
    title: "Keyword metrics",
    description:
      "Volume, CPC, difficulty, intent and trend for a list of keywords (up to 700). Pass cityLocationCode for city or region volume (up to 100 keywords, flat $0.15).",
    feature: "keyword_research",
    ttl: 7 * DAY,
    input: z.object({
      keywords: zKeywords(700),
      includeClickstream: z.boolean().default(false).describe("Doubles the price. Not available with cityLocationCode."),
      cityLocationCode: z.number().int().positive().optional().describe("City or region location code for local volume"),
      country: z.string().length(2).optional().describe("ISO country code, e.g. us. Defaults to the project's country."),
      language,
    }).superRefine((i, ctx) => {
      // City and region volume comes from a different endpoint that takes at most 100 keywords.
      if (i.cityLocationCode != null && i.keywords.length > 100) {
        ctx.addIssue({ code: "custom", path: ["keywords"], message: "City-level volume supports up to 100 keywords per request" });
      }
    }),
    estimate: (i) =>
      i.cityLocationCode
        ? est(estimateCost("/v1/seo/keywords", { keywords: i.keywords }))
        : est(estimateCost("/v1/seo/keywords/overview", { keywords: i.keywords, include_clickstream: i.includeClickstream })),
    run: async (yep, i, p) => {
      if (i.cityLocationCode) {
        const res = await yep.keywords.metrics({ keywords: i.keywords, location_code: i.cityLocationCode, language: i.language ?? p.language });
        return { data: res.data, costUsd: res.costUsd };
      }
      const res = await yep.keywords.overview({
        keywords: i.keywords,
        location: (i.country ?? p.country).toLowerCase(),
        language: i.language ?? p.language,
        include_clickstream: i.includeClickstream || undefined,
      });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "serp",
    title: "Google results",
    description:
      "Live Google results for a query: organic results plus SERP features (featured snippet, People Also Ask, local pack and more). $0.01 per 10 results, or $0.03 when the query uses site:, inurl:, intitle:, intext:, allinurl:, allintitle: or filetype:. time and sortByDate find recent results at no extra cost. Set one of locationCode, locationName or coordinates for city-level results.",
    feature: "serp",
    ttl: HOUR,
    input: z.object({
      query: zQuery(),
      depth: z.number().int().min(10).max(100).default(20),
      device: z.enum(["desktop", "mobile"]).default("desktop"),
      time: z.enum(["hour", "day", "week", "month", "year"]).optional().describe("Only results from the past hour, day, week, month or year"),
      sortByDate: z.boolean().optional().describe("Newest results first"),
      locationName: z.string().max(200).optional().describe('e.g. "Austin,Texas,United States"'),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      locationCode,
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/serp/google", { query: i.query, depth: i.depth })),
    run: async (yep, i, p) => {
      const where =
        i.latitude != null && i.longitude != null
          ? { coordinates: { latitude: i.latitude, longitude: i.longitude } }
          : i.locationName
            ? { location_name: i.locationName }
            : { location_code: i.locationCode ?? p.locationCode };
      const res = await yep.serp.google({ query: i.query, depth: i.depth, device: i.device, language: i.language ?? p.language, time: i.time, sort_by_date: i.sortByDate || undefined, ...where });
      return { data: normalizeSerp(res.data), costUsd: res.costUsd };
    },
  }),
  define({
    name: "autocomplete",
    title: "Google autocomplete",
    description: "Google autocomplete suggestions for a query. $0.01.",
    feature: "keyword_research",
    ttl: DAY,
    input: z.object({ query: zQuery(200), locationCode, language }),
    estimate: (i) => est(estimateCost("/v1/serp/google-autocomplete", { query: i.query })),
    run: async (yep, i, p) => {
      const res = await yep.serp.googleAutocomplete({ query: i.query, ...loc(i, p) });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "serp_features",
    title: "SERP features and AI Overviews",
    description:
      "For up to 100 keywords: which SERP features Google shows on the first page (AI Overview, featured snippet, People Also Ask, local pack, video and more), the pages each AI Overview cites, and, when a domain is given, the features it owns, whether the AI Overview cites it and its organic position in the top 10. $0.01 per keyword, $0.03 for one with an operator such as site:.",
    feature: "serp",
    ttl: 6 * HOUR,
    input: z.object({
      keywords: zKeywords(100, { itemMax: 300 }),
      domain: domain.optional().describe("Optional: your domain, to see which features you own and whether AI Overviews cite you"),
      device: z.enum(["desktop", "mobile"]).default("desktop"),
      locationCode,
      language,
    }),
    estimate: (i) => {
      // Keywords with an operator such as site: cost more than the rest.
      const total = sum(...i.keywords.map((query) => estimateCost("/v1/serp/google", { query, depth: 10 }).min));
      return { min: total, max: total, formula: "$0.01 per keyword, $0.03 with an operator such as site:" };
    },
    run: async (yep, i, p) => {
      const own = i.domain ?? null;
      // Each keyword is billed separately; failed ones are reported, the rest returned (and not cached).
      const rows = await mapLimit(i.keywords, 5, async (keyword) => {
        try {
          const res = await yep.serp.google({ query: keyword, depth: 10, device: i.device, ...loc(i, p) });
          const { features, ownedFeatures, aiOverview } = serpFeatures(res.data, own);
          const organic = res.data.results.filter((r) => r.type === "organic");
          const index = own ? organic.findIndex((r) => hostMatches(serpResultHost(r), own)) : -1;
          return {
            keyword,
            features,
            ownedFeatures,
            aiOverview: aiOverview ? { cited: own ? ownedFeatures.some((f) => f === "aiOverview" || f === "ai_overview") : null, sources: aiOverview.sources.slice(0, 20) } : null,
            position: index >= 0 ? index + 1 : null,
            url: index >= 0 ? (organic[index]?.url ?? null) : null,
            costUsd: res.costUsd,
            error: null as string | null,
            reason: undefined as unknown,
          };
        } catch (error) {
          return { keyword, features: [] as string[], ownedFeatures: [] as string[], aiOverview: null, position: null, url: null, costUsd: 0, error: errorText(error) as string | null, reason: error as unknown };
        }
      });
      const failed = rows.filter((row) => row.error);
      // All failed: the first error as it came, so a bad key or empty balance reads as such.
      if (failed.length === rows.length && failed[0]) throw failed[0].reason;
      return {
        data: { domain: own, device: i.device, keywords: rows.map(({ costUsd: _cost, reason: _reason, ...row }) => row) },
        costUsd: sum(...rows.map((row) => row.costUsd)),
        partial: failed.length > 0,
      };
    },
  }),
  define({
    name: "keyword_difficulty",
    title: "Keyword difficulty",
    description: "Keyword difficulty (0 easy to 100 hard) for up to 1,000 keywords at once. Use it when only difficulty is needed. Country-level data.",
    feature: "keyword_research",
    ttl: 7 * DAY,
    input: z.object({
      keywords: zKeywords(1000),
      country: z.string().length(2).optional().describe("ISO country code, e.g. us. Defaults to the project's country."),
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/seo/keywords/difficulty", { keywords: i.keywords })),
    run: async (yep, i, p) => {
      const res = await yep.keywords.difficulty({ keywords: i.keywords, location: (i.country ?? p.country).toLowerCase(), language: i.language ?? p.language });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "keyword_trends",
    title: "Search trends",
    description: "Google Trends interest over time for up to 5 keywords. $0.02.",
    feature: "keyword_research",
    ttl: DAY,
    input: z.object({ keywords: zKeywords(5, { itemMax: 100 }), country: z.string().length(2).optional() }),
    estimate: (i) => est(estimateCost("/v1/seo/trends", { keywords: i.keywords })),
    run: async (yep, i, p) => {
      const res = await yep.keywords.trends({ keywords: i.keywords, location: (i.country ?? p.country).toLowerCase() });
      // HybridAPI sometimes answers with one blank point ({ date: "", values: [] }). Don't cache that as a result.
      if (!res.data.timeline?.some((point) => point.date && point.values?.length)) {
        throw new AppError(502, "upstream_empty", "Google Trends returned no data for these keywords. Try again later.");
      }
      return { data: res.data, costUsd: res.costUsd };
    },
  }),

  // ── Domain ────────────────────────────────────────────────────────────────
  define({
    name: "domain_overview",
    title: "Domain overview",
    description:
      "Estimated organic traffic, ranking keywords, backlink totals ($0.08), plus optional ranking distribution with new/up/down/lost movement ($0.04) and Domain Rating / URL Rating ($0.02).",
    feature: "domain_overview",
    ttl: DAY,
    input: z.object({
      domain,
      includeDistribution: z.boolean().default(true),
      includeAuthority: z.boolean().default(true),
      locationCode,
      language,
    }),
    estimate: (i) =>
      addEstimates(
        est(estimateCost("/v1/seo/domain/overview", { domain: i.domain })),
        ...(i.includeDistribution ? [est(estimateCost("/v1/seo/domain/rank-overview", { domain: i.domain }))] : []),
        ...(i.includeAuthority ? [est(estimateCost("/v1/seo/domain/metrics", { domain: i.domain }))] : []),
      ),
    run: async (yep, i, p) => {
      // rank-overview takes a country rather than a code: use the requested market's.
      const country = i.locationCode != null && i.locationCode !== p.locationCode ? (await locationInfo(i.locationCode)).country : p.country;
      const parts = await Promise.allSettled([
        yep.domain.overview({ domain: i.domain, ...loc(i, p) }),
        i.includeDistribution ? yep.domain.rankOverview({ domain: i.domain, location: country, language: i.language ?? p.language }) : null,
        i.includeAuthority ? yep.domain.metrics({ domain: i.domain }) : null,
      ]);
      const [overview, distribution, authority] = parts.map((part) => (part.status === "fulfilled" ? part.value : null));
      const failures = parts.filter((part): part is PromiseRejectedResult => part.status === "rejected");
      // Every part is billed separately. When one fails, the others were still paid for, so they
      // are returned (but not cached), and only a total failure is an error.
      const requested = 1 + Number(i.includeDistribution) + Number(i.includeAuthority);
      if (failures.length === requested) throw failures[0]?.reason;
      return {
        data: {
          overview: overview?.data ?? null,
          distribution: distribution?.data ?? null,
          authority: authority?.data ?? null,
          ...(failures.length ? { errors: failures.map((failure) => errorText(failure.reason)) } : {}),
        },
        costUsd: sum(overview?.costUsd ?? 0, distribution?.costUsd ?? 0, authority?.costUsd ?? 0),
        partial: failures.length > 0,
      };
    },
  }),
  define({
    name: "domain_traffic",
    title: "Website traffic",
    description:
      "Estimated monthly organic and paid search traffic, with organic and paid keyword counts, for up to 1,000 domains at once, in one country. Use it to compare a site with its competitors.",
    feature: "domain_overview",
    ttl: DAY,
    input: z.object({
      domains: z.array(domain).min(1).max(1000),
      country: z.string().length(2).optional().describe("ISO country code, e.g. us. Defaults to the project's country."),
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/seo/domain/traffic", { targets: i.domains })),
    run: async (yep, i, p) => {
      const domains = [...new Set(i.domains)];
      const res = await yep.domain.traffic({ targets: domains, location: (i.country ?? p.country).toLowerCase(), language: i.language ?? p.language });
      // Returned in the order asked, with a zero row for any domain HybridAPI left out.
      const byDomain = new Map((res.data.domains ?? []).map((row) => [row.domain.toLowerCase(), row]));
      const rows = domains.map((d) => byDomain.get(d) ?? { domain: d, organicKeywords: 0, organicTraffic: 0, paidKeywords: 0, paidTraffic: 0 });
      return { data: { domains: rows }, costUsd: res.costUsd };
    },
  }),
  define({
    name: "domain_keywords",
    title: "Domain keywords",
    description:
      "Keywords a domain ranks for, with position, ranking URL, volume and estimated traffic. Filter by position range or by URL path (pathPrefix for a subfolder, exactPath for one page). Sorted by traffic, it covers positions 1 to 20 unless you set a position range.",
    feature: "domain_overview",
    ttl: DAY,
    input: z.object({
      domain,
      limit: limit(1000, 100),
      offset,
      sort: z.enum(["traffic:desc", "position:asc", "volume:desc", "cpc:desc"]).default("traffic:desc"),
      minPosition: z.number().int().min(1).max(100).optional(),
      maxPosition: z.number().int().min(1).max(100).optional(),
      pathPrefix: z.string().max(500).optional().describe('e.g. "/blog/"'),
      exactPath: z.string().max(500).optional().describe('e.g. "/pricing"'),
      locationCode,
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/seo/domain/keywords", { domain: i.domain, limit: i.limit })),
    run: async (yep, i, p) => {
      // HybridAPI cannot sort by traffic. Nearly all of a domain's traffic comes from keywords in the
      // top 20, so "most traffic" asks for those by volume and ranks them by traffic here.
      const byTraffic = i.sort === "traffic:desc";
      const maxPosition = i.maxPosition ?? (byTraffic && i.minPosition == null ? 20 : undefined);
      const filters: KeywordFilter[] = [];
      if (i.minPosition != null) filters.push({ field: "position", op: ">=", value: i.minPosition });
      if (maxPosition != null) filters.push({ field: "position", op: "<=", value: maxPosition });
      // The URL filter matches the path only ("/pricing"), never a full URL.
      if (i.exactPath) filters.push({ field: "url", op: "=", value: i.exactPath });
      else if (i.pathPrefix) filters.push({ field: "url", op: "like", value: `${i.pathPrefix}%` });
      const res = await yep.domain.keywords({
        domain: i.domain,
        limit: i.limit,
        offset: i.offset || undefined,
        sort: [byTraffic ? "volume:desc" : i.sort],
        filters: filters.length ? filters : undefined,
        ...loc(i, p),
      });
      if (!byTraffic) return { data: res.data, costUsd: res.costUsd };
      const keywords = [...(res.data.keywords ?? [])].sort((a, b) => (b.traffic ?? 0) - (a.traffic ?? 0));
      return { data: { ...res.data, keywords }, costUsd: res.costUsd };
    },
  }),
  define({
    name: "url_metrics",
    title: "Page and domain authority",
    description:
      "For up to 10 URLs (or domains): the page's URL Rating, backlinks, referring domains, organic traffic and keywords, and the site's Domain Rating. $0.02 per URL. Use it on the top results of a SERP.",
    feature: "serp",
    ttl: 7 * DAY,
    // Validated but not rewritten: each row echoes the URL as sent, which is how pages match their metrics.
    input: z.object({ urls: z.array(z.string().trim().max(2000).refine((url) => cleanTarget(url) !== null, "Enter a domain like example.com, or a full page URL.")).min(1).max(10) }),
    estimate: (i) => {
      const each = estimateCost("/v1/seo/domain/metrics", { domain: i.urls[0] ?? "" });
      return { min: sum(...i.urls.map(() => each.min)), max: sum(...i.urls.map(() => each.max ?? each.min)), formula: `$${each.min.toFixed(2)} per URL` };
    },
    run: async (yep, i) => {
      // Each URL is billed separately; failed ones are reported, the rest returned (and not cached).
      const results = await mapLimit(i.urls, 4, async (url) => {
        try {
          const res = await yep.domain.metrics({ domain: cleanTarget(url) ?? url });
          return { url, page: res.data.page ?? null, domain: res.data.domainMetrics ?? null, costUsd: res.costUsd };
        } catch (error) {
          return { url, page: null, domain: null, costUsd: 0, error: errorText(error), reason: error };
        }
      });
      const failed = results.filter((row) => "error" in row);
      // All failed: the first error as it came, so a bad key or empty balance reads as such.
      if (failed.length === results.length && failed[0]) throw failed[0].reason;
      return {
        data: { urls: results.map(({ costUsd: _cost, reason: _reason, ...row }) => row) },
        costUsd: sum(...results.map((row) => row.costUsd)),
        partial: failed.length > 0,
      };
    },
  }),
  define({
    name: "domain_pages",
    title: "Top pages",
    description: "A domain's pages ranked by estimated organic traffic, with keyword counts and top-3 / top-10 counts.",
    feature: "domain_overview",
    ttl: DAY,
    input: z.object({ domain, limit: limit(1000, 100), offset, locationCode, language }),
    estimate: (i) => est(estimateCost("/v1/seo/domain/pages", { domain: i.domain, limit: i.limit })),
    run: async (yep, i, p) => {
      const res = await yep.domain.pages({ domain: i.domain, limit: i.limit, offset: i.offset || undefined, ...loc(i, p) });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),

  // ── Competitors ───────────────────────────────────────────────────────────
  define({
    name: "competitors_domain",
    title: "Organic competitors",
    description: "Domains that rank for the same keywords as a domain, with shared keyword counts and estimated traffic.",
    feature: "competitors",
    ttl: 7 * DAY,
    input: z.object({ domain, limit: limit(1000, 50), locationCode, language }),
    estimate: (i) => est(estimateCost("/v1/seo/competitors/domain", { domain: i.domain, limit: i.limit })),
    run: async (yep, i, p) => {
      const res = await yep.competitors.domain({ domain: i.domain, limit: i.limit, ...loc(i, p) });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "competitors_serp",
    title: "SERP competitors",
    description: "Domains that rank most often for a set of keywords (up to 200), with average position and visibility.",
    feature: "competitors",
    ttl: 7 * DAY,
    input: z.object({ keywords: zKeywords(200), limit: limit(1000, 50), locationCode, language }),
    estimate: (i) => est(estimateCost("/v1/seo/competitors/serp", { keywords: i.keywords, limit: i.limit })),
    run: async (yep, i, p) => {
      const res = await yep.competitors.serp({ keywords: i.keywords, limit: i.limit, ...loc(i, p) });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "keyword_gap",
    title: "Keyword gap",
    description:
      "Compare two domains. mode=gap returns keywords the competitor ranks for and your domain does not; mode=shared returns keywords both rank for, with each side's position when the provider has it.",
    feature: "competitors",
    ttl: 7 * DAY,
    input: z.object({
      domain: domain.describe("Your domain"),
      competitor: domain.describe("Competitor domain"),
      mode: z.enum(["gap", "shared"]).default("gap"),
      limit: limit(1000, 100),
      minVolume: z.number().int().min(0).optional(),
      maxDifficulty: z.number().int().min(0).max(100).optional(),
      locationCode,
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/seo/competitors/keywords", { domain1: i.competitor, domain2: i.domain, limit: i.limit })),
    run: async (yep, i, p) => {
      // In gap mode the competitor is domain1: keywords domain1 has that domain2 lacks.
      const res = await yep.competitors.keywords({
        domain1: i.mode === "gap" ? i.competitor : i.domain,
        domain2: i.mode === "gap" ? i.domain : i.competitor,
        intersections: i.mode === "shared",
        limit: i.limit,
        filters: keywordFilters(i),
        sort: ["volume:desc"],
        ...loc(i, p),
      });
      return { data: { mode: i.mode, ...res.data }, costUsd: res.costUsd };
    },
  }),

  // ── Backlinks ─────────────────────────────────────────────────────────────
  define({
    name: "backlinks_summary",
    title: "Backlink summary",
    description: "Totals for a domain or URL: backlinks, referring domains, dofollow/nofollow, broken links, spam score. $0.05.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({ target }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/summary", { target: i.target })),
    run: async (yep, i) => {
      const res = await yep.backlinks.summary({ target: i.target });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "backlinks_history",
    title: "Backlink history",
    description: "Monthly backlink and referring-domain totals with new and lost counts. $0.05.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({ target, dateFrom: z.string().date().optional(), dateTo: z.string().date().optional() }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/history", { target: i.target })),
    run: async (yep, i) => {
      const res = await yep.backlinks.history({ target: i.target, date_from: i.dateFrom, date_to: i.dateTo });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "backlinks_list",
    title: "Backlinks",
    description: "Individual backlinks to a domain or URL. onePerDomain keeps the strongest link from each referring domain.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({
      target,
      limit: limit(1000, 100),
      offset,
      onePerDomain: z.boolean().default(true),
      status: z.enum(["live", "lost", "all"]).default("live"),
      dofollowOnly: z.boolean().default(false),
      brokenOnly: z.boolean().default(false),
      sort: z.enum(["rank:desc", "first_seen:desc", "last_seen:desc", "spam_score:asc", "spam_score:desc", "domain_authority:desc"]).default("rank:desc"),
    }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/list", { target: i.target, limit: i.limit })),
    run: async (yep, i) => {
      const res = await yep.backlinks.list({
        target: i.target,
        limit: i.limit,
        offset: i.offset || undefined,
        mode: i.onePerDomain ? "one_per_domain" : "as_is",
        status: i.status,
        dofollow: i.dofollowOnly || undefined,
        broken: i.brokenOnly || undefined,
        sort: i.sort,
      });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "backlinks_referring_domains",
    title: "Referring domains",
    description: "Domains linking to a target, with link counts, rank and spam score.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({
      target,
      limit: limit(1000, 100),
      offset,
      status: z.enum(["live", "lost", "all"]).default("live"),
      sort: z.enum(["rank:desc", "backlinks:desc", "first_seen:desc", "spam_score:asc", "spam_score:desc"]).default("rank:desc"),
    }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/referring-domains", { target: i.target, limit: i.limit })),
    run: async (yep, i) => {
      const res = await yep.backlinks.referringDomains({ target: i.target, limit: i.limit, offset: i.offset || undefined, status: i.status, sort: i.sort });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "backlinks_anchors",
    title: "Anchor text",
    description: "Anchor texts used in links to a target, with backlink and referring-domain counts.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({ target, limit: limit(1000, 100) }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/anchors", { target: i.target, limit: i.limit })),
    run: async (yep, i) => {
      const res = await yep.backlinks.anchors({ target: i.target, limit: i.limit });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "backlinks_pages",
    title: "Top linked pages",
    description: "Pages on a domain that attract the most backlinks.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({ target, limit: limit(1000, 100), offset, sort: z.enum(["backlinks:desc", "referring_domains:desc", "rank:desc"]).default("referring_domains:desc") }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/pages", { target: i.target, limit: i.limit })),
    run: async (yep, i) => {
      const res = await yep.backlinks.pages({ target: i.target, limit: i.limit, offset: i.offset || undefined, sort: i.sort });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "link_intersect",
    title: "Link intersect",
    description:
      "Domains that link to 2 to 20 targets. mode all (default): only domains linking to every target. mode partial: domains linking to the FIRST target and at least one other, with targets[n] true or false for each (n is the target's 1-based position). For a backlink gap, list 2+ competitors first and your own domain last with mode partial, and keep the rows where your flag is false.",
    feature: "backlinks",
    ttl: DAY,
    input: z.object({ targets: z.array(domain).min(2).max(20), limit: limit(1000, 100), mode: z.enum(["all", "partial"]).default("all") }),
    estimate: (i) => est(estimateCost("/v1/seo/backlinks/domain-intersection", { targets: i.targets, limit: i.limit })),
    run: async (yep, i) => {
      const res = await yep.backlinks.domainIntersection({ targets: i.targets, limit: i.limit, intersection_mode: i.mode });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),

  // ── On-page ───────────────────────────────────────────────────────────────
  define({
    name: "onpage_check",
    title: "On-page check",
    description: "Quick check of one URL: status, title, description, headings, word count, link and image counts. $0.03.",
    feature: "site_audit",
    ttl: HOUR,
    input: z.object({ url: zUrl() }),
    estimate: (i) => est(estimateCost("/v1/seo/onpage/instant", { url: i.url })),
    run: async (yep, i) => {
      const res = await yep.onpage.instant({ url: i.url });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "lighthouse",
    title: "Lighthouse",
    description:
      "Lighthouse scores and Core Web Vitals for a URL on mobile or desktop, with every failed audit, its estimated saving and a severity (critical: saves 300 ms+ or scores under 0.5; warning: saves 100 ms+ or scores under 0.9), most serious first. $0.05.",
    feature: "site_audit",
    ttl: HOUR,
    input: z.object({ url: zUrl(), device: z.enum(["mobile", "desktop"]).default("mobile") }),
    estimate: (i) => est(estimateCost("/v1/seo/onpage/lighthouse", { url: i.url })),
    run: async (yep, i) => {
      const res = await yep.onpage.lighthouse({ url: i.url, device: i.device, include_audits: true });
      const audits = res.data.audits ? sortLighthouseAudits(res.data.audits) : undefined;
      return { data: { ...res.data, audits }, costUsd: res.costUsd };
    },
  }),

  // ── Local ─────────────────────────────────────────────────────────────────
  define({
    name: "maps_search",
    title: "Find businesses",
    description:
      "Search Google Maps places by text query (up to 20). Pass latitude, longitude and radiusM to prefer results around a point. $0.07.",
    feature: "local_seo",
    ttl: DAY,
    input: z.object({
      query: zQuery(200),
      limit: z.number().int().min(1).max(20).default(10),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      radiusM: z.number().int().min(1).max(50000).default(5000),
      language,
    }),
    estimate: (i) => est(estimateCost("/v1/maps/search", { query: i.query })),
    run: async (yep, i, p) => {
      const bias =
        i.latitude != null && i.longitude != null
          ? { location_bias: { latitude: i.latitude, longitude: i.longitude, radius_m: i.radiusM } }
          : { region: p.country };
      const res = await yep.maps.search({ query: i.query, limit: i.limit, language: i.language ?? p.language, ...bias });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "maps_grid",
    title: "Local rank grid",
    description:
      "Google Maps rankings for a keyword across a grid of points around a place: the top 20 businesses at every point, so any business's rank can be read in each cell. Give the place as text (a city or an address) or as latitude and longitude. $0.07 per point, plus $0.07 to find a place given as text (3x3 $0.63-0.70, 5x5 $1.75-1.82, 7x7 $3.43-3.50).",
    feature: "local_seo",
    ttl: DAY,
    input: z
      .object({
        keyword: zKeyword(),
        near: z.string().trim().min(2).max(300).optional().describe('Place the grid centres on, e.g. "Austin, Texas, United States"'),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        size: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(5),
        spacingM: z.number().int().min(200).max(10000).default(1000).describe("Metres between grid points"),
        language,
      })
      .refine((i) => i.near != null || (i.latitude != null && i.longitude != null), { message: "Give near, or latitude and longitude" }),
    estimate: (i) => {
      const searches = i.size * i.size + (i.latitude != null && i.longitude != null ? 0 : 1);
      const cost = Math.round(searches * MAPS_SEARCH_USD * 100) / 100;
      return { min: cost, max: cost, formula: `$${MAPS_SEARCH_USD.toFixed(2)} per grid point` };
    },
    run: async (yep, i, p) => {
      const language = i.language ?? p.language;
      let costUsd = 0;
      let center: { lat: number; lng: number; name: string | null; address: string | null };
      if (i.latitude != null && i.longitude != null) {
        center = { lat: i.latitude, lng: i.longitude, name: null, address: null };
      } else {
        const found = await yep.maps.search({ query: i.near as string, limit: 1, language, region: p.country });
        costUsd += found.costUsd;
        const place = found.data.results[0];
        if (!place) throw badRequest(`Could not find "${i.near}" on Google Maps. Try a city with its state or country.`);
        center = { lat: place.latitude, lng: place.longitude, name: place.name, address: place.address };
      }
      // Each point biases the search to a circle half the spacing wide, like a searcher standing there.
      const radius = Math.min(50000, Math.max(250, Math.round(i.spacingM / 2)));
      const points = await mapLimit(buildGrid(center.lat, center.lng, i.size, i.spacingM), 5, async (point) => {
        try {
          const res = await yep.maps.search({
            query: i.keyword,
            limit: 20,
            language,
            location_bias: { latitude: point.lat, longitude: point.lng, radius_m: radius },
            rank_preference: "relevance",
          });
          costUsd += res.costUsd;
          const places = res.data.results.map((place) => ({
            id: place.id,
            name: place.name,
            rating: place.rating ?? null,
            reviews: place.userRatingCount ?? null,
            address: place.address,
            category: place.primaryType ?? null,
            lat: place.latitude,
            lng: place.longitude,
            url: place.googleMapsUrl ?? null,
          }));
          return { ...point, places, error: null as string | null, reason: undefined as unknown };
        } catch (error) {
          return { ...point, places: [] as never[], error: errorText(error) as string | null, reason: error as unknown };
        }
      });
      const failed = points.filter((point) => point.error);
      // Every point failed: the first error as it came, so a bad key or empty balance reads as such.
      if (failed.length === points.length && failed[0]) throw failed[0].reason;
      return {
        data: { keyword: i.keyword, center, size: i.size, spacingM: i.spacingM, points: points.map(({ reason: _reason, ...point }) => point) },
        costUsd: sum(costUsd),
        partial: failed.length > 0,
      };
    },
  }),
  define({
    name: "maps_place",
    title: "Business profile",
    description: "Full Google Business profile for a place ID: categories, hours, phone, website, rating, photos, amenities. $0.05.",
    feature: "local_seo",
    ttl: DAY,
    input: z.object({ placeId: z.string().min(5).max(300) }),
    estimate: (i) => est(estimateCost("/v1/maps/place", { place_id: i.placeId })),
    run: async (yep, i, p) => {
      const res = await yep.maps.place({ place_id: i.placeId, language: p.language });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),
  define({
    name: "maps_reviews",
    title: "Reviews",
    description: "Google reviews for a place (10 to 150), with owner replies. $0.015 per 100 reviews, minimum $0.01.",
    feature: "local_seo",
    ttl: 6 * HOUR,
    input: z.object({
      placeId: z.string().min(5).max(300),
      depth: z.number().int().min(10).max(150).default(50),
      sortBy: z.enum(["newest", "relevant", "highest_rating", "lowest_rating"]).default("newest"),
    }),
    estimate: (i) => est(estimateCost("/v1/maps/reviews", { place_id: i.placeId, depth: i.depth })),
    run: async (yep, i, p) => {
      const res = await yep.maps.reviews({ place_id: i.placeId, depth: i.depth, sort_by: i.sortBy, language: p.language });
      return { data: res.data, costUsd: res.costUsd };
    },
  }),

  // ── AI ────────────────────────────────────────────────────────────────────
  define({
    name: "ai_citations",
    title: "AI visibility check",
    description:
      "Ask one question to several AI assistants with web search on, and get each answer with the sources it cited, in order: links cleaned and redirects resolved, so citations can be compared across assistants. Token-priced per model, usually $0.03 to $0.30 each.",
    feature: "ai_visibility",
    ttl: DAY,
    input: z.object({
      prompt: z.string().trim().min(3).max(2000),
      models: z.array(z.string().min(3).max(100)).min(1).max(6),
    }),
    estimate: (i) => ({ min: sum(...i.models.map(() => 0.01)), max: null, formula: "token-priced per model; $0.01 minimum each" }),
    run: async (yep, i, _project, { maxCostUsd }) => {
      // As in ai_compare: with a ceiling, one model at a time, each reserving $0.03 for search.
      let spent = 0;
      const answers = await mapLimit(i.models, maxCostUsd == null ? 6 : 1, async (model) => {
        if (maxCostUsd != null && spent + 0.03 > maxCostUsd) {
          return { model, answer: "", sources: [] as { url: string; title?: string }[], costUsd: 0, error: `Skipped: the $${maxCostUsd.toFixed(2)} cost ceiling was reached` as string | null, reason: undefined as unknown };
        }
        try {
          const res = await withUpstreamRetry(() => yep.ai.chat({ model, messages: [{ role: "user", content: i.prompt }], webSearch: true, maxTokens: 1200 }));
          spent += res.costUsd;
          const content = res.data.message.content;
          const resolved = await Promise.all((res.data.sources ?? []).map(resolveCitation));
          const sources = cleanSources(resolved.filter((source): source is { url: string; title?: string } => source !== null));
          return { model, answer: typeof content === "string" ? content : "", sources, costUsd: res.costUsd, error: null as string | null, reason: undefined as unknown };
        } catch (error) {
          return { model, answer: "", sources: [] as { url: string; title?: string }[], costUsd: 0, error: errorText(error) as string | null, reason: error as unknown };
        }
      });
      // Every model failed: the first provider error, so the user sees what to fix (key, credits).
      if (answers.every((answer) => answer.error)) {
        const first = answers.find((answer) => answer.reason !== undefined);
        throw first ? first.reason : new Error(answers[0]?.error ?? "Every model failed");
      }
      return { data: { prompt: i.prompt, answers: answers.map(({ reason: _reason, ...answer }) => answer) }, costUsd: sum(...answers.map((a) => a.costUsd)), partial: answers.some((a) => a.error) };
    },
  }),
  define({
    name: "ai_compare",
    title: "Prompt explorer",
    description:
      "Ask one prompt to several AI models side by side, with web search on, and get each answer and its cited sources. Token-priced per model; search adds roughly a cent or more per call.",
    feature: "ai_visibility",
    ttl: 0,
    input: z.object({
      prompt: z.string().trim().min(3).max(2000),
      models: z.array(z.string().min(3).max(100)).min(1).max(8),
      webSearch: z.boolean().default(true),
    }),
    estimate: (i) => ({ min: sum(...i.models.map(() => 0.01)), max: null, formula: "token-priced per model; $0.01 minimum each" }),
    run: async (yep, i, _project, { maxCostUsd }) => {
      // Token-priced answers have no upper price. With a ceiling the models are asked one at a
      // time, each reserving $0.01 ($0.03 with web search), and the rest are skipped once the next
      // reservation would cross it. The total can still end above the ceiling by however much the
      // last answer cost beyond its reservation.
      let spent = 0;
      const reserve = i.webSearch ? 0.03 : 0.01;
      const answers = await mapLimit(i.models, maxCostUsd == null ? 4 : 1, async (model) => {
        if (maxCostUsd != null && spent + reserve > maxCostUsd) {
          return { model, answer: "", sources: [], costUsd: 0, error: `Skipped: the $${maxCostUsd.toFixed(2)} cost ceiling was reached` as string | null };
        }
        try {
          const res = await withUpstreamRetry(() => yep.ai.chat({ model, messages: [{ role: "user", content: i.prompt }], webSearch: i.webSearch || undefined, maxTokens: 1200 }));
          spent += res.costUsd;
          const content = res.data.message.content;
          return { model, answer: typeof content === "string" ? content : "", sources: res.data.sources ?? [], costUsd: res.costUsd, error: null as string | null };
        } catch (error) {
          return { model, answer: "", sources: [], costUsd: 0, error: error instanceof Error ? error.message : "Failed" };
        }
      });
      return { data: { prompt: i.prompt, webSearch: i.webSearch, answers }, costUsd: sum(...answers.map((a) => a.costUsd)) };
    },
  }),
];

// ── SEO audit ─────────────────────────────────────────────────────────────────
// A whole-domain audit made of the lookups above, so every number matches the tool it comes from.
// Not the Site audit, which crawls pages: this one reads search data only.

const partOf = (name: string): Lookup => {
  const found = lookups.find((l) => l.name === name);
  if (!found) throw new Error(`Unknown lookup ${name}`);
  return found;
};

/** A part with no data (a new site has no backlink summary) is an empty section, not a failure. */
const isNoData = (error: unknown) => /\bempty\b|no data/i.test(errorText(error));

type AuditInput = { domain: string; competitors?: string[]; locationCode?: number; language?: string };

/** The parts of an audit and their inputs. Gaps need competitors, so they run second. */
function auditParts(i: AuditInput, competitors: string[]) {
  const market = { locationCode: i.locationCode, language: i.language };
  const first = {
    overview: ["domain_overview", { domain: i.domain, ...market }],
    keywords: ["domain_keywords", { domain: i.domain, limit: 50, ...market }],
    striking: ["domain_keywords", { domain: i.domain, limit: 100, sort: "volume:desc", minPosition: 4, maxPosition: 20, ...market }],
    pages: ["domain_pages", { domain: i.domain, limit: 20, ...market }],
    backlinks: ["backlinks_summary", { target: i.domain }],
    referringDomains: ["backlinks_referring_domains", { target: i.domain, limit: 20 }],
    anchors: ["backlinks_anchors", { target: i.domain, limit: 10 }],
    competitors: ["competitors_domain", { domain: i.domain, limit: 20, ...market }],
  } as const;
  const [top, second] = competitors;
  const gaps = {
    ...(top ? { keywordGap: ["keyword_gap", { domain: i.domain, competitor: top, limit: 200, maxDifficulty: 60, ...market }] as const } : {}),
    ...(top ? { backlinkGap: ["link_intersect", { targets: [top, ...(second ? [second] : []), i.domain], mode: "partial", limit: 100 }] as const } : {}),
  };
  return { first, gaps };
}

lookups.push(
  define({
    name: "seo_audit",
    title: "SEO audit",
    description:
      "A full SEO audit of a domain from search data, in one call: traffic, Domain Rating, ranking spread and movement, top keywords and pages, backlink profile, organic competitors, and opportunities (keywords close to the top 3, a competitor's keywords the domain lacks, sites linking to competitors but not to it) with findings in order of importance. It does not crawl the site; for technical issues use start_site_audit. Pass up to 3 competitors to compare with, or the top organic competitors are used.",
    feature: "seo_audit",
    ttl: DAY,
    input: z.object({
      domain,
      competitors: z.array(domain).max(3).optional().describe("Competitors to compare with. Default: the top organic competitors, leaving out platforms like YouTube and Reddit."),
      locationCode,
      language,
    }),
    estimate: (i, p) => {
      const { first, gaps } = auditParts(i, ["competitor-a.com", "competitor-b.com"]);
      return addEstimates(...[...Object.values(first), ...Object.values(gaps)].map(([name, input]) => partOf(name).estimate(partOf(name).input.parse(input), p)));
    },
    run: async (_yep, i, _p, { part }) => {
      let costUsd = 0;
      const errors: { part: string; message: string }[] = [];
      const runParts = async <K extends string>(parts: Record<K, readonly [string, object]>) => {
        const keys = Object.keys(parts) as K[];
        const settled = await Promise.allSettled(keys.map((key) => part(parts[key][0], parts[key][1])));
        const out = {} as Record<K, any>;
        settled.forEach((result, index) => {
          const key = keys[index] as K;
          if (result.status === "fulfilled") {
            costUsd = sum(costUsd, result.value.costUsd);
            out[key] = result.value.data;
          } else {
            out[key] = null;
            if (!isNoData(result.reason)) errors.push({ part: key, message: errorText(result.reason) });
          }
        });
        return { out, failed: settled.filter((r) => r.status === "rejected" && !isNoData(r.reason)).length, reasons: settled.flatMap((r) => (r.status === "rejected" ? [r.reason] : [])) };
      };

      const { first } = auditParts(i, []);
      const one = await runParts(first);
      // Nothing came back: the key, the balance or the domain is wrong. Say so as the provider did.
      if (one.failed === Object.keys(first).length) throw one.reasons[0];
      const r = one.out;

      const competitorRows = ((r.competitors?.competitors ?? []) as CompetitorRow[]).filter((row) => toDomain(row.domain) !== i.domain);
      const compared = i.competitors?.length ? i.competitors : pickCompetitors(i.domain, competitorRows, 2).map((row) => row.domain);
      const { gaps } = auditParts(i, compared);
      const two = Object.keys(gaps).length ? (await runParts(gaps as Record<string, readonly [string, object]>)).out : {};

      const overview = r.overview?.overview ?? null;
      const organic = r.overview?.distribution?.organic ?? null;
      const authority = r.overview?.authority?.domainMetrics ?? null;
      const positions = organic?.positions
        ? { top3: organic.positions.pos1 + organic.positions.pos2_3, top10: organic.positions.pos1 + organic.positions.pos2_3 + organic.positions.pos4_10, page2: organic.positions.pos11_20 }
        : null;
      const pages = (r.pages?.pages ?? []) as { url: string; traffic: number }[];
      const organicTraffic = overview?.organicTraffic ?? organic?.traffic ?? null;
      const topPage = pages[0];
      const striking = strikingDistance(r.striking?.keywords ?? []);
      // What the domain is about, from what it already ranks for, to keep the gap on topic.
      const topic = topicWords([...(r.keywords?.keywords ?? []), ...(r.striking?.keywords ?? [])].map((row: { keyword: string }) => row.keyword));
      const keywordGap = { competitor: compared[0] ?? null, keywords: keywordGapOpportunities((two as Record<string, any>).keywordGap?.keywords ?? [], topic) };
      const gapCompetitors = compared.slice(0, 2);
      const linkGap = { competitors: gapCompetitors, domains: backlinkGap((two as Record<string, any>).backlinkGap?.intersections ?? [], gapCompetitors, i.domain) };
      const summary = {
        domainRating: authority?.domainRating ?? null,
        organicTraffic,
        trafficValue: organic?.trafficCost ?? null,
        organicKeywords: overview?.organicKeywords ?? organic?.keywords ?? null,
        backlinks: r.backlinks?.totalBacklinks ?? overview?.backlinks ?? null,
        referringDomains: r.backlinks?.referringDomains ?? overview?.referringDomains ?? null,
        positions,
        movement: organic?.movement ?? null,
      };

      return {
        data: {
          domain: i.domain,
          summary,
          findings: findings({
            domain: i.domain,
            organicKeywords: summary.organicKeywords,
            organicTraffic,
            domainRating: summary.domainRating,
            referringDomains: summary.referringDomains,
            movement: summary.movement,
            positions,
            topPageShare: topPage && organicTraffic ? { url: topPage.url, share: topPage.traffic / organicTraffic } : null,
            striking,
            keywordGap,
            backlinkGap: linkGap,
          }),
          opportunities: { strikingDistance: striking, keywordGap, backlinkGap: linkGap },
          // Keywords per position bucket (pos1, pos2_3 … pos91_100), for the ranking chart.
          positionBuckets: organic?.positions ?? null,
          keywords: { total: r.keywords?.total ?? null, top: r.keywords?.keywords ?? [] },
          pages: { total: r.pages?.total ?? null, top: pages },
          backlinks: { summary: r.backlinks ?? null, referringDomains: r.referringDomains?.referringDomains ?? [], anchors: r.anchors?.anchors ?? [] },
          competitors: competitorRows.slice(0, 10).map((row) => ({ ...row, compared: compared.includes(toDomain(row.domain)) })),
          ...(errors.length ? { errors } : {}),
        },
        costUsd,
        partial: errors.length > 0,
      };
    },
  }),
);

export const lookupByName = new Map(lookups.map((l) => [l.name, l]));
