import catalog from "./models.json" with { type: "json" };

export * from "./agent-setup";
export * from "./language";
export * from "./lighthouse";

export type AiModel = {
  id: string;
  name: string;
  provider: string;
  contextWindow: number | null;
  /** USD per million input tokens, as listed in HybridAPI's docs when this file was generated. */
  inputPerM: number | null;
  outputPerM: number | null;
  /** Searches the web on every request, with or without the webSearch option. */
  searchGrounded: boolean;
};

/** Snapshot of HybridAPI's chat models. The API's live list takes precedence when it can be read. */
export const MODEL_CATALOG: AiModel[] = catalog;

/**
 * One current model per assistant people actually use, labelled by product.
 * `default` marks the set preselected for a new project.
 */
export const CURATED_MODELS: { id: string; assistant: string; default: boolean }[] = [
  { id: "openai/gpt-6-sol", assistant: "ChatGPT", default: true },
  { id: "google/gemini-3.8-flash", assistant: "Gemini", default: true },
  { id: "anthropic/claude-sonnet-5", assistant: "Claude", default: true },
  { id: "perplexity/sonar", assistant: "Perplexity", default: true },
  { id: "x-ai/grok-4.7", assistant: "Grok", default: false },
  { id: "meta/muse-spark-1.3", assistant: "Meta AI", default: false },
  { id: "deepseek/deepseek-v4-pro", assistant: "DeepSeek", default: false },
];

/**
 * How many Google results a rank check reads: 20, 50 or 100 (the default, like most rank trackers).
 * HybridAPI bills $0.01 per 10, so a check costs $0.02, $0.05 or $0.10. SERP features count toward the
 * depth, so a 20-result check usually covers 15 to 18 organic positions.
 */
export const RANK_DEPTHS = [20, 50, 100] as const;
export type RankDepth = (typeof RANK_DEPTHS)[number];
export const RANK_DEPTH: RankDepth = 100;
export const rankCheckUsd = (depth: number) => Math.ceil(depth / 10) / 100;
export const RANK_CHECK_USD = rankCheckUsd(RANK_DEPTH);

export const DEFAULT_MODEL_IDS = CURATED_MODELS.filter((m) => m.default).map((m) => m.id);

export function assistantName(modelId: string): string {
  const curated = CURATED_MODELS.find((m) => m.id === modelId);
  if (curated) return curated.assistant;
  return MODEL_CATALOG.find((m) => m.id === modelId)?.name ?? modelId;
}

export type Schedule = "manual" | "daily" | "weekly" | "monthly";

export const RUNS_PER_MONTH: Record<Schedule, number> = { manual: 0, daily: 30, weekly: 4.35, monthly: 1 };
export * from "./clean";
export * from "./serp-site";
