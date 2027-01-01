import { createHash } from 'node:crypto';
import { fullText, label, parseElements } from './dom';
import type { PageElement } from './dom';
import type { Heading, HreflangEntry, PageImage, PageLink, SecurityHeaders, StructuredDataBlock } from './types';
import { normalizeUrl } from './url';
import type { NormalizeOptions } from './url';

export interface ExtractContext {
  /** URL the document was served from; base for relative references. */
  url: string;
  isInternal: (url: string) => boolean;
  normalize?: NormalizeOptions;
}

export interface ExtractedPage {
  title: string | null;
  titleCount: number;
  metaDescription: string | null;
  metaDescriptionCount: number;
  metaRobots: string | null;
  metaRefresh: string | null;
  canonical: string | null;
  canonicalCount: number;
  h1s: string[];
  headings: Heading[];
  wordCount: number;
  contentHash: string | null;
  lang: string | null;
  hreflang: HreflangEntry[];
  internalLinks: PageLink[];
  externalLinks: PageLink[];
  images: PageImage[];
  imageCount: number;
  imagesMissingAlt: number;
  scripts: string[];
  stylesheets: string[];
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  structuredData: StructuredDataBlock[];
  hasMicrodata: boolean;
  viewport: string | null;
  mixedContent: string[];
  jsRenderingSuspected: boolean;
}

const MAX_LINKS = 2000;
/** Longer addresses are not followed or listed: no real page needs one, and every link of a crawl is kept in memory. */
const MAX_URL = 2048;
const MAX_IMAGES = 1000;
const MAX_ASSETS = 200;
const MAX_HEADINGS = 300;
const MAX_MIXED = 50;
const SKIPPED_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'head']);
/** Ids that JavaScript frameworks render a page into. */
const SHELL_ROOTS = new Set(['root', 'app', '__next', '__nuxt']);

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

export function countWords(text: string): number {
  let count = 0;
  for (const segment of segmenter.segment(text)) if (segment.isWordLike) count++;
  return count;
}

/** Properties checked per schema.org type. Deliberately small: the ones search engines reject a block without. */
const REQUIRED_PROPERTIES: Record<string, string[]> = {
  Article: ['headline'],
  NewsArticle: ['headline'],
  BlogPosting: ['headline'],
  Product: ['name'],
  BreadcrumbList: ['itemListElement'],
  FAQPage: ['mainEntity'],
  HowTo: ['name', 'step'],
  Organization: ['name'],
  LocalBusiness: ['name', 'address'],
  Person: ['name'],
  WebSite: ['url'],
  Event: ['name', 'startDate'],
  Recipe: ['name'],
  VideoObject: ['name', 'uploadDate'],
  JobPosting: ['title'],
};

function typesOf(node: Record<string, unknown>): string[] {
  const raw = node['@type'];
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return list.filter((t): t is string => typeof t === 'string');
}

export function analyseJsonLd(raw: string): StructuredDataBlock {
  const text = raw.trim();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { types: [], problems: [], error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  const types = new Set<string>();
  const problems: string[] = [];
  const top: unknown[] = Array.isArray(data) ? data : [data];
  const nodes: Record<string, unknown>[] = [];
  let hasContext = false;
  for (const item of top) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      problems.push('Top-level value is not an object');
      continue;
    }
    const node = item as Record<string, unknown>;
    if (node['@context'] !== undefined) hasContext = true;
    const graph = node['@graph'];
    if (Array.isArray(graph)) {
      for (const member of graph) {
        if (typeof member === 'object' && member !== null && !Array.isArray(member)) {
          nodes.push(member as Record<string, unknown>);
        }
      }
    } else {
      nodes.push(node);
    }
  }
  if (nodes.length > 0 && !hasContext) problems.push('Missing "@context"');
  for (const node of nodes) {
    const nodeTypes = typesOf(node);
    if (nodeTypes.length === 0) {
      problems.push('Item without "@type"');
      continue;
    }
    for (const type of nodeTypes) {
      types.add(type);
      for (const prop of REQUIRED_PROPERTIES[type] ?? []) {
        const value = node[prop];
        if (value === undefined || value === null || value === '') problems.push(`${type}: missing "${prop}"`);
      }
    }
  }
  return { types: [...types], problems };
}

export function extractPage(html: string, ctx: ExtractContext): ExtractedPage {
  const elements = parseElements(html);
  const named = (...names: string[]) => elements.filter((el) => names.includes(el.name));
  const metas = named('meta');
  const linkTags = named('link');
  const scriptTags = named('script');
  const imageTags = named('img');
  const pageIsHttps = ctx.url.startsWith('https://');

  let base = ctx.url;
  const baseHref = named('base').find((el) => el.attr('href') !== undefined)?.attr('href');
  if (baseHref) {
    try {
      base = new URL(baseHref, ctx.url).href;
    } catch {
      // keep the document URL
    }
  }
  const resolve = (ref: string): string | null => {
    if (ref.length > MAX_URL) return null;
    const url = normalizeUrl(ref, base, ctx.normalize);
    return url && url.length <= MAX_URL ? url : null;
  };

  const titleEls = named('title').filter((el) => !el.inSvg);
  const title = collapse(fullText(titleEls[0])) || null;

  let metaDescription: string | null = null;
  let metaDescriptionCount = 0;
  let metaRefresh: string | null = null;
  let viewport: string | null = null;
  const robotsValues: string[] = [];
  const openGraph: Record<string, string> = {};
  const twitter: Record<string, string> = {};
  for (const m of metas) {
    const name = (m.attr('name') ?? '').toLowerCase().trim();
    const property = (m.attr('property') ?? '').toLowerCase().trim();
    const content = collapse(m.attr('content') ?? '');
    if ((m.attr('http-equiv') ?? '').toLowerCase().trim() === 'refresh' && metaRefresh === null) {
      // content="5; url=/next" — only a refresh that names a URL is a redirect.
      const target = /url\s*=\s*['"]?([^'"]+)/i.exec(content)?.[1];
      if (target) metaRefresh = resolve(target.trim());
    }
    if (name === 'description') {
      metaDescriptionCount++;
      if (metaDescription === null) metaDescription = content || null;
    } else if (name === 'robots' || name === 'googlebot') {
      if (content) robotsValues.push(content.toLowerCase());
    } else if (name === 'viewport' && viewport === null) viewport = content || null;
    const key = property || name;
    if (key.startsWith('og:') && content && openGraph[key] === undefined) openGraph[key] = content;
    else if (key.startsWith('twitter:') && content && twitter[key] === undefined) twitter[key] = content;
  }

  const canonicals: string[] = [];
  const hreflang: HreflangEntry[] = [];
  for (const l of linkTags) {
    const rel = (l.attr('rel') ?? '').toLowerCase().split(/\s+/);
    const href = (l.attr('href') ?? '').trim();
    if (!href) continue;
    if (rel.includes('canonical')) {
      const abs = resolve(href);
      if (abs) canonicals.push(abs);
    } else if (rel.includes('alternate')) {
      const lang = (l.attr('hreflang') ?? '').trim();
      const abs = resolve(href);
      if (lang && abs) hreflang.push({ lang, href: abs });
    }
  }

  const headings: Heading[] = [];
  const h1s: string[] = [];
  for (const el of named('h1', 'h2', 'h3', 'h4', 'h5', 'h6')) {
    const level = Number(el.name.slice(1));
    const text = collapse(label(el).text).slice(0, 300);
    if (level === 1 && text) h1s.push(text);
    if (headings.length < MAX_HEADINGS) headings.push({ level, text });
  }

  const internalLinks: PageLink[] = [];
  const externalLinks: PageLink[] = [];
  // One entry per target: a followed link wins over a nofollow one, and the first non-empty anchor is kept.
  const seenLinks = new Map<string, PageLink>();
  for (const a of named('a')) {
    const href = (a.attr('href') ?? '').trim();
    if (!href || href.startsWith('#')) continue;
    const abs = resolve(href);
    if (!abs) continue;
    const rel = (a.attr('rel') ?? '').toLowerCase().trim();
    const { text, alt } = label(a);
    const anchor = (
      collapse(text) ||
      collapse(alt) ||
      collapse(a.attr('aria-label') ?? '') ||
      collapse(a.attr('title') ?? '')
    ).slice(0, 200);
    const nofollow = rel.split(/\s+/).includes('nofollow');
    const seen = seenLinks.get(abs);
    if (seen) {
      if (seen.nofollow && !nofollow) Object.assign(seen, { nofollow: false, rel });
      if (!seen.anchor && anchor) seen.anchor = anchor;
      continue;
    }
    if (seenLinks.size >= MAX_LINKS) break;
    const link: PageLink = { url: abs, anchor, rel, nofollow };
    seenLinks.set(abs, link);
    (ctx.isInternal(abs) ? internalLinks : externalLinks).push(link);
  }

  const images: PageImage[] = [];
  let imageCount = 0;
  let imagesMissingAlt = 0;
  for (const img of imageTags) {
    const alt = img.attr('alt');
    imageCount++;
    if (alt === undefined) imagesMissingAlt++;
    if (images.length < MAX_IMAGES) {
      const src = (img.attr('src') ?? img.attr('data-src') ?? '').trim();
      images.push({ src, alt: alt ?? null, url: src && !/^data:/i.test(src) ? resolve(src) : null });
    }
  }

  const stylesheetTags = linkTags.filter((el) => /(?:^|\s)stylesheet(?:\s|$)/i.test(el.attr('rel') ?? ''));
  const collect = (tags: PageElement[], attr: string): string[] => {
    const out = new Set<string>();
    for (const el of tags) {
      if (out.size >= MAX_ASSETS) break;
      const value = (el.attr(attr) ?? '').trim();
      const abs = value ? resolve(value) : null;
      if (abs) out.add(abs);
    }
    return [...out];
  };
  const scripts = collect(scriptTags, 'src');
  const stylesheets = collect(stylesheetTags, 'href');

  const mixedContent: string[] = [];
  if (pageIsHttps) {
    const loaded: [PageElement[], string][] = [
      [named('img', 'script', 'iframe', 'video', 'audio', 'source', 'embed'), 'src'],
      [stylesheetTags, 'href'],
      [named('object'), 'data'],
    ];
    for (const [tags, attr] of loaded) {
      for (const el of tags) {
        const value = (el.attr(attr) ?? '').trim();
        if (/^http:\/\//i.test(value) && mixedContent.length < MAX_MIXED && !mixedContent.includes(value)) {
          mixedContent.push(value);
        }
      }
    }
  }

  const structuredData: StructuredDataBlock[] = [];
  for (const s of scriptTags) {
    if ((s.attr('type') ?? '').toLowerCase().trim() === 'application/ld+json') structuredData.push(analyseJsonLd(fullText(s)));
  }

  const hasScript = scriptTags.some((el) => {
    const type = (el.attr('type') ?? '').toLowerCase();
    return type === '' || type === 'module' || type.includes('javascript');
  });
  const hasShellRoot = elements.some((el) => el.inBody && (el.name === 'app-root' || SHELL_ROOTS.has(el.attr('id') ?? '')));

  const text = collapse(fullText(named('body')[0], ' ', SKIPPED_TEXT_TAGS));
  const wordCount = countWords(text);

  return {
    title,
    titleCount: titleEls.length,
    metaDescription,
    metaDescriptionCount,
    metaRobots: robotsValues.length > 0 ? robotsValues.join(', ') : null,
    metaRefresh,
    canonical: canonicals[0] ?? null,
    canonicalCount: canonicals.length,
    h1s,
    headings,
    wordCount,
    contentHash: wordCount > 0 ? createHash('sha256').update(text.toLowerCase()).digest('hex') : null,
    lang: named('html')[0]?.attr('lang')?.trim() || null,
    hreflang,
    internalLinks,
    externalLinks,
    images,
    imageCount,
    imagesMissingAlt,
    scripts,
    stylesheets,
    openGraph,
    twitter,
    structuredData,
    hasMicrodata: elements.some((el) => el.attr('itemscope') !== undefined),
    viewport,
    mixedContent,
    jsRenderingSuspected:
      hasShellRoot && hasScript && wordCount < 20 && headings.length === 0 && seenLinks.size === 0 && imageCount === 0,
  };
}

/** Canonical URL from a `Link: <...>; rel="canonical"` header. */
export function canonicalFromLinkHeader(header: string | null, baseUrl: string, normalize?: NormalizeOptions): string | null {
  if (!header) return null;
  for (const part of header.split(/,(?=\s*<)/)) {
    const match = /<([^>]+)>\s*;(.*)/s.exec(part);
    if (!match) continue;
    if (/rel\s*=\s*"?[^";]*\bcanonical\b/i.test(match[2] ?? '')) return normalizeUrl(match[1] ?? '', baseUrl, normalize);
  }
  return null;
}

export function extractSecurityHeaders(headers: Headers | null): SecurityHeaders {
  const get = (name: string): string | null => headers?.get(name) ?? null;
  return {
    strictTransportSecurity: get('strict-transport-security'),
    contentSecurityPolicy: get('content-security-policy'),
    xContentTypeOptions: get('x-content-type-options'),
    xFrameOptions: get('x-frame-options'),
    referrerPolicy: get('referrer-policy'),
    permissionsPolicy: get('permissions-policy'),
  };
}
