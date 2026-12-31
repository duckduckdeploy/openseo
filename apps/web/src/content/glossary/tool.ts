import type { ScreenName } from '@/components/screenshot';
import { inSentence } from '@/lib/site';
import { features } from '../features';
import { tools } from '../tools';
import { shortName } from './index';
import type { GlossaryCategory, GlossaryTerm } from './types';

/** The part of OpenSEO a glossary page points to, with a screenshot of it. */
export interface GlossaryTool {
  title: string;
  body: string;
  href: string;
  label: string;
  shot: ScreenName;
  alt: string;
  /** The screenshot shows a made-up site. */
  sample?: boolean;
}

type Shot = Pick<GlossaryTool, 'shot' | 'alt' | 'sample'>;

const agentSetup: Shot = { shot: 'agent-setup', alt: 'Connecting an AI agent in OpenSEO: the MCP endpoint and a setup prompt to copy into Claude, Cursor or Codex' };

/** Screens for the pages that are not research tools; those have their own (content/tools.ts). */
const SHOTS: Record<string, Shot> = {
  '/features/keyword-rank-tracker': { shot: 'rank-tracker', alt: 'The OpenSEO rank tracker: tracked keywords with their positions, changes and position distribution' },
  '/features/site-audit': { shot: 'site-audit-tool', alt: 'An OpenSEO site audit: health score, AI discoverability score, issue counts and the top issues' },
  '/docs/audit-checks': { shot: 'site-audit-tool-top-issues', alt: 'The top issues of an OpenSEO site audit, each with the number of pages affected' },
  '/features/ai-visibility-tracker': { shot: 'ai-tracking', alt: 'AI visibility tracking in OpenSEO: how often AI assistants cite a site, by model and prompt' },
  '/features/local-rank-tracker': { shot: 'local-grid', alt: 'The OpenSEO local rank tracker: a business’s Google Maps rank at each point of a grid over a city' },
  '/features/search-console-dashboard': {
    shot: 'search-performance',
    alt: 'Search performance in OpenSEO: clicks, impressions, CTR and average position against the previous period, and a list of striking-distance queries',
    sample: true,
  },
  '/features/seo-mcp-server': agentSetup,
  '/docs/mcp': agentSetup,
};

/** What a term with no use of its own in OpenSEO shows: the closest tool. */
const BY_CATEGORY: Record<GlossaryCategory, string> = {
  basics: '/tools/seo-audit',
  keywords: '/tools/keyword-analysis-tool',
  'on-page': '/tools/on-page-seo-audit',
  technical: '/tools/site-audit',
  links: '/tools/backlink-checker',
  serp: '/tools/serp-checker',
  local: '/tools/local-rank-checker',
  'ai-search': '/tools/ai-visibility-checker',
  content: '/tools/seo-audit',
  analytics: '/features/search-console-dashboard',
  spam: '/tools/seo-audit',
};

const toolAt = (href: string) => tools.find((tool) => href === `/tools/${tool.slug}`);

function shotOf(href: string): Shot {
  const shot = SHOTS[href] ?? toolAt(href)?.hero;
  if (!shot) throw new Error(`No screenshot for ${href}: add one to SHOTS in content/glossary/tool.ts`);
  return shot;
}

export function glossaryTool(term: GlossaryTerm): GlossaryTool {
  if (term.openseo) return { title: `${shortName(term)} in OpenSEO`, ...term.openseo, ...shotOf(term.openseo.href) };
  const href = BY_CATEGORY[term.category];
  const tool = toolAt(href);
  const feature = features.find((item) => href === `/features/${item.slug}`);
  const page = tool ?? feature;
  if (!page) throw new Error(`No tool or feature at ${href}`);
  const name = inSentence(page.h1);
  return { title: `Try the OpenSEO ${name}`, body: page.summary, href, label: `Open the ${name}`, ...shotOf(href) };
}
