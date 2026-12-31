import type { Faq } from './pricing';

/**
 * The /best-seo-mcp-servers roundup. Licences, prices, hosting and tool counts were checked on each
 * vendor's own docs, pricing page or repository. Write only what the vendor states, "not stated"
 * otherwise, and recheck `CHECKED` and every row together. Moz is left out until its MCP can be
 * verified on moz.com.
 */
export const CHECKED = 'December 2026';
/** In the title and H1. */
export const YEAR = 2027;

export interface SeoMcpServer {
  id: string;
  name: string;
  url: string;
  urlLabel: string;
  maker: string;
  /** As the vendor states it. */
  licence: string;
  /** One line for the table: what data the agent gets. */
  covers: string;
  runs: string;
  /** The cheapest way to use it, as listed. */
  cost: string;
  tools: string;
  summary: string;
  goodFor: string[];
  keepInMind: string[];
  ours?: boolean;
}

export const seoMcpServers: SeoMcpServer[] = [
  {
    id: 'openseo',
    name: 'OpenSEO',
    url: '/features/seo-mcp-server',
    urlLabel: 'MCP server',
    maker: 'OpenSEO',
    licence: 'MIT',
    covers: 'Keywords, SERPs to the top 100, backlinks, competitors, rank tracking, site audit, AI visibility, local and Search Console',
    runs: 'Hosted (OAuth or API key), or self-hosted with Docker',
    cost: 'Free; data billed per lookup to your own HybridAPI key, no plan',
    tools: '76',
    summary:
      'Ours. One open-source server that covers what usually takes three or four: keyword research, live SERPs, backlinks and link gap, competitors, rank tracking, site audits with Lighthouse, AI visibility across ChatGPT, Gemini, Claude and Perplexity, geo-grid local rankings, and free tools for your own Search Console data, indexing and IndexNow. Every paid tool takes a dry run and a spending ceiling.',
    goodFor: ['One server for the whole SEO workflow', 'Agents with a hard spending cap per call', 'Your own Search Console data, free'],
    keepInMind: ['Search data comes through one provider (HybridAPI), not its own index', 'A young project, in active development'],
    ours: true,
  },
  {
    id: 'dataforseo',
    name: 'DataForSEO MCP',
    url: 'https://github.com/dataforseo/mcp-server-typescript',
    urlLabel: 'GitHub',
    maker: 'DataForSEO',
    licence: 'Apache-2.0',
    covers: 'Raw access to the DataForSEO APIs: SERPs, keywords, backlinks, on-page, domain analytics',
    runs: 'Hosted, or local with npx or Docker',
    cost: '$1 trial credit, then pay as you go from a $50 top-up',
    tools: '4 (a generic API request tool that reads the docs)',
    summary:
      'The data provider behind many SEO tools, with an open-source MCP server. Version 3 gives the agent the API documentation and one generic request tool, so it can call almost any DataForSEO endpoint. Powerful and cheap per call, but the agent does the work of building each request.',
    goodFor: ['Developers who want raw data at API prices', 'Custom agents that need endpoints no tool wraps'],
    keepInMind: ['The agent has to compose raw API requests', 'No rank tracking projects or dashboards around the data'],
  },
  {
    id: 'composio-instant',
    name: 'Composio Instant',
    url: 'https://composio.dev/instant',
    urlLabel: 'Product page',
    maker: 'Composio',
    licence: 'Not stated for the service (its SDK is MIT)',
    covers: 'Pay-per-call tools from other providers, SEO data among them: DataForSEO, Ahrefs, Semrush, SE Ranking, SerpApi, Firecrawl and Exa',
    runs: 'Hosted, OAuth or API key',
    cost: '$2 one-time credit without a card, then pay per call from a prepaid balance, with no markup',
    tools: '1,500+ as stated, most of them not for SEO',
    summary:
      'One hosted MCP connection to paid tools from many providers, billed per call to a single Composio balance, so your agent can use some Ahrefs, Semrush or DataForSEO data without an account at each. The agent sees a few meta-tools that search for the right tool and run it. Apps you connect with your own account, such as Google Search Console, work through the same connection without an Instant charge.',
    goodFor: ['Trying data from several SEO providers without a subscription to each', 'Agents that mix SEO data with scraping, search and other apps'],
    keepInMind: [
      'Only part of each provider’s tools run on Instant; the rest, and all of Search Console, need your own account',
      'No hard spending cap: Composio says balance checks are not a strict limit per call',
      'No rank tracker or site audit of its own',
    ],
  },
  {
    id: 'ahrefs',
    name: 'Ahrefs MCP',
    url: 'https://docs.ahrefs.com/mcp/docs/introduction',
    urlLabel: 'Docs',
    maker: 'Ahrefs',
    licence: 'Not stated',
    covers: 'Ahrefs data: backlinks, keywords, Site Explorer, rankings, Site Audit, Brand Radar',
    runs: 'Hosted, OAuth or MCP key',
    cost: 'Ahrefs plan from Lite, $129 a month',
    tools: 'Not stated',
    summary:
      'Ahrefs’ hosted MCP server, for Ahrefs customers. It reads from Ahrefs’ own index and draws on the API units in your plan.',
    goodFor: ['Teams already paying for Ahrefs', 'Deep backlink research from Ahrefs’ index'],
    keepInMind: ['Needs an Ahrefs subscription', 'Usage draws on monthly API units; Ahrefs’ terms forbid calling it from scripts or bridges'],
  },
  {
    id: 'semrush',
    name: 'Semrush MCP',
    url: 'https://developer.semrush.com/api/v4/semrush-mcp/overview/',
    urlLabel: 'Docs',
    maker: 'Semrush',
    licence: 'Not stated',
    covers: 'Semrush data: keywords, domains, backlinks, Projects (read-only)',
    runs: 'Hosted, OAuth or API key',
    cost: 'Semrush One Starter, $199 a month (50K API units)',
    tools: 'Not stated',
    summary: 'Semrush’s hosted MCP server, for Semrush subscribers. It reads Semrush’s keyword, domain and backlink databases, and your Projects read-only, using the API units in your plan.',
    goodFor: ['Teams already on Semrush', 'Competitive and keyword data from Semrush’s databases'],
    keepInMind: ['Needs a Semrush One or SEO Classic plan; its pricing page now lists MCP only from the $199 plan', 'Clients outside Semrush’s supported list need approval from Semrush Support'],
  },
  {
    id: 'se-ranking',
    name: 'SE Ranking MCP',
    url: 'https://seranking.com/api/integrations/mcp/',
    urlLabel: 'Docs',
    maker: 'SE Ranking',
    licence: 'Not stated (its Claude skills are MIT)',
    covers: 'Keywords, backlinks, rank tracking, site audit, local, AI visibility',
    runs: 'Hosted',
    cost: '14-day trial with 100K credits, then $50 for 250K credits',
    tools: '180+',
    summary: 'A broad hosted server from SE Ranking with over 180 tools across its data and projects, including rank tracking, audits, local and AI visibility. It is included in every SE Ranking plan, or works on credit packs.',
    goodFor: ['A very wide tool set', 'SE Ranking customers'],
    keepInMind: ['Hosted only', 'API keys can’t be made read-only yet'],
  },
  {
    id: 'nightwatch',
    name: 'Nightwatch SEO MCP',
    url: 'https://nightwatch.io/seo-mcp/',
    urlLabel: 'Product page',
    maker: 'Nightwatch',
    licence: 'Not stated',
    covers: 'Your Nightwatch rank tracking, keyword ideas, competitors and SERP snapshots',
    runs: 'Hosted, OAuth (API token for clients without it)',
    cost: 'Nightwatch Starter, €79 a month billed yearly; 14-day free trial',
    tools: '28',
    summary: 'A hosted MCP server for the Nightwatch rank tracker, so an agent can read your tracked rankings and also add keywords and competitors. It comes with every plan, the free trial included.',
    goodFor: ['Nightwatch customers', 'Asking an agent about rankings you already track'],
    keepInMind: ['Needs a Nightwatch plan', 'Not read-only: it can change your projects, so review what the agent asks to do'],
  },
  {
    id: 'serpstat',
    name: 'Serpstat MCP',
    url: 'https://api-docs.serpstat.com/mcp/intro',
    urlLabel: 'Docs',
    maker: 'Serpstat',
    licence: 'Not stated for the hosted server (the local one is MIT)',
    covers: 'Serpstat data: keywords, domains, backlinks, rank tracking, site audit, AI visibility',
    runs: 'Hosted, OAuth or API token; or local with npx',
    cost: 'API and MCP pack, $20 once for 50,000 credits, valid 12 months',
    tools: '146 hosted, 65 local',
    summary: 'Serpstat’s server now runs hosted, with 146 tools over its keyword, domain, backlink, rank tracking, audit and AI visibility data. The older open-source package, with 65 tools, still runs locally. A one-time credit pack makes it usable without a plan.',
    goodFor: ['Serpstat customers', 'Paying once instead of a subscription'],
    keepInMind: ['The $20 pack covers the API and MCP only, not Serpstat’s web tools', 'Limited to 1 request a second on Team'],
  },
  {
    id: 'mangools',
    name: 'Mangools MCP (beta)',
    url: 'https://mangools.com/mcp',
    urlLabel: 'Product page',
    maker: 'Mangools',
    licence: 'Not stated',
    covers: 'Mangools data: keywords, SERPs, rank tracking, backlinks and site profiles',
    runs: 'Hosted, OAuth or token',
    cost: 'Free account: 100 keyword and 100 SERP lookups once, then small daily limits; plans from $37.70 a month',
    tools: 'About 35',
    summary: 'A beta hosted server for Mangools’ keyword, SERP, rank tracking and backlink tools, with a small free allowance to try it.',
    goodFor: ['Trying keyword research in an agent for free', 'Mangools customers'],
    keepInMind: ['In beta', 'The welcome allowance is one-time; after it, free accounts have low daily limits'],
  },
  {
    id: 'keywords-everywhere',
    name: 'Keywords Everywhere MCP',
    url: 'https://keywordseverywhere.com/mcp.html',
    urlLabel: 'Product page',
    maker: 'Keywords Everywhere',
    licence: 'Not stated',
    covers: 'Keyword volumes, related keywords and backlink data',
    runs: 'Hosted, API key or OAuth',
    cost: 'Bronze, $84 a year for 100K credits (annual only)',
    tools: '14, all read-only',
    summary: 'A light hosted server over Keywords Everywhere’s credits, for volumes, related keywords and backlinks. Cheap if you already use the extension.',
    goodFor: ['Low-cost keyword volumes', 'Keywords Everywhere users'],
    keepInMind: ['No rank tracking or audits', 'Annual billing only; up to 120 calls a minute'],
  },
  {
    id: 'mcp-gsc',
    name: 'mcp-gsc (Search Console)',
    url: 'https://github.com/AminForou/mcp-gsc',
    urlLabel: 'GitHub',
    maker: 'Amin Foroutan (community)',
    licence: 'MIT',
    covers: 'Your own Google Search Console data',
    runs: 'Local with uvx, Python, Docker or a Claude Desktop bundle',
    cost: 'Free',
    tools: '23',
    summary: 'A popular community Search Console server: performance data, URL inspection and sitemaps for properties you own. Google has not announced a supported Search Console MCP server of its own.',
    goodFor: ['Free Search Console analysis in an agent', 'Running locally with your own Google credentials'],
    keepInMind: ['Your own sites only: no keyword or competitor data', 'Doesn’t work in the claude.ai browser'],
  },
  {
    id: 'similarweb',
    name: 'Similarweb MCP',
    url: 'https://www.similarweb.com/corp/ai/mcp/',
    urlLabel: 'Product page',
    maker: 'Similarweb',
    licence: 'Not stated',
    covers: 'Website traffic, keyword, app and market data',
    runs: 'Hosted',
    cost: 'API-only, Business or Enterprise plan; price not stated',
    tools: 'About 48',
    summary: 'Similarweb’s hosted server for traffic and market intelligence on any website.',
    goodFor: ['Traffic and market research at enterprise level'],
    keepInMind: ['Needs a plan with API access, and no price is listed'],
  },
];

/** Which server for which job: one line each. */
export const pickByJob: { job: string; pick: string }[] = [
  { job: 'One server for the whole SEO workflow, no plan', pick: 'OpenSEO' },
  { job: 'Your own Search Console data, free', pick: 'OpenSEO (free tools) or mcp-gsc' },
  { job: 'You already pay for Ahrefs or Semrush', pick: 'Their own MCP, on your plan' },
  { job: 'Raw API data for a custom agent', pick: 'DataForSEO MCP' },
  { job: 'Several paid providers on one balance', pick: 'Composio Instant' },
  { job: 'The widest tool set on one vendor', pick: 'SE Ranking MCP' },
  { job: 'Cheap keyword volumes', pick: 'Keywords Everywhere or Mangools (free allowance)' },
];

export const seoMcpFaqs: Faq[] = [
  {
    question: 'What is an SEO MCP server?',
    answer: [
      'A server that gives an AI agent SEO tools through the [Model Context Protocol](/glossary/mcp). Once connected, Claude, ChatGPT, Cursor or another MCP client can look up keyword volumes, read live Google results, check backlinks or your Search Console data, and act on what it finds, from one instruction.',
    ],
  },
  {
    question: 'What is the best SEO MCP server?',
    answer: [
      'There is no single best one; it depends on what you already pay for. If you are on Ahrefs or Semrush, use their MCP with your plan. For raw data in a custom agent, DataForSEO. For one server that covers keywords, SERPs, backlinks, rank tracking, audits, AI visibility and Search Console with no subscription, OpenSEO.',
    ],
  },
  {
    question: 'Is there a free SEO MCP server?',
    answer: [
      'The software can be free: OpenSEO, DataForSEO’s server, Serpstat’s local server and mcp-gsc are open source, and OpenSEO charges nothing for its hosted server either. Search Console data is free in OpenSEO and mcp-gsc because Google doesn’t charge for it. Keyword, SERP and backlink data always comes from a paid source: a provider billed per lookup or a vendor plan.',
    ],
  },
  {
    question: 'How do I connect an SEO MCP server to Claude?',
    answer: [
      'In Claude, add a custom connector with the server’s URL (for OpenSEO, its /mcp endpoint) and sign in when asked; in Claude Code, run claude mcp add with the URL. Local servers are added to the client’s config file instead. See [Connect your agent](/docs/tutorials/agents).',
    ],
  },
  {
    question: 'How do I stop an agent from overspending on SEO data?',
    answer: [
      'Use a server that quotes before it spends and enforces a ceiling. OpenSEO’s paid tools take dry_run (price only) and max_cost_usd (refused above it), and a monthly limit stops all spending. With vendor plans, the plan’s units or credits are the limit. With Composio Instant, the prepaid balance is, though Composio says it is not a strict cap per call.',
    ],
  },
];
