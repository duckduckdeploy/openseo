import type { UrlPattern } from './types';

const TRACKING_PARAM =
  /^(utm_[a-z0-9_]+|gclid|gclsrc|dclid|gbraid|wbraid|fbclid|msclkid|yclid|twclid|ttclid|igshid|mc_cid|mc_eid|_ga|_gl|_hsenc|_hsmi|mkt_tok)$/i;

export interface NormalizeOptions {
  stripTrackingParams?: boolean;
  trailingSlash?: 'preserve' | 'strip';
  /** Sort query parameters by name. Default true; the crawler sorts only for its dedupe key and fetches the original order. */
  sortQuery?: boolean;
}

function paramKey(pair: string): string {
  const raw = pair.split('=', 1)[0] ?? '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

/**
 * Canonical string form of an http(s) URL, or null for anything else.
 * Lower-cases scheme and host, drops default ports, fragments and empty queries, resolves dot segments,
 * sorts query parameters by name (unless `sortQuery: false`), optionally strips tracking parameters and trailing slashes.
 */
export function normalizeUrl(input: string, base?: string, opts: NormalizeOptions = {}): string | null {
  let u: URL;
  try {
    u = new URL(input.trim(), base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname) return null;
  u.hash = '';
  if (u.hostname.endsWith('.')) u.hostname = u.hostname.slice(0, -1);

  let pairs = u.search.length > 1 ? u.search.slice(1).split('&').filter((p) => p !== '') : [];
  if (opts.stripTrackingParams) pairs = pairs.filter((p) => !TRACKING_PARAM.test(paramKey(p)));
  const keyed = pairs.map((pair, index) => ({ pair, key: paramKey(pair), index }));
  if (opts.sortQuery !== false) keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index));
  u.search = keyed.length > 0 ? `?${keyed.map((k) => k.pair).join('&')}` : '';

  if (opts.trailingSlash === 'strip' && u.pathname.length > 1 && u.pathname.endsWith('/')) {
    let end = u.pathname.length;
    while (u.pathname[end - 1] === '/') end--;
    u.pathname = u.pathname.slice(0, end) || '/';
  }
  return u.href;
}

/** Adds `https://` when the input has no scheme. */
export function withScheme(input: string): string {
  const trimmed = input.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function stripWww(hostname: string): string {
  return hostname.startsWith('www.') ? hostname.slice(4) : hostname;
}

export function effectivePort(u: URL): number {
  if (u.port) return Number(u.port);
  return u.protocol === 'https:' ? 443 : 80;
}

/**
 * Whole-string wildcard match, `*` standing for any characters. Patterns come from users, so this
 * takes the first place each literal part fits instead of a RegExp, which could backtrack for minutes.
 */
function matchesGlob(text: string, glob: string): boolean {
  const parts = glob.split('*');
  const first = parts[0] ?? '';
  if (parts.length === 1) return text === glob;
  const last = parts[parts.length - 1] ?? '';
  if (text.length < first.length + last.length || !text.startsWith(first) || !text.endsWith(last)) return false;
  const end = text.length - last.length;
  let from = first.length;
  for (const part of parts.slice(1, -1)) {
    const at = text.indexOf(part, from);
    if (at === -1 || at + part.length > end) return false;
    from = at + part.length;
  }
  return true;
}

export function matchesPattern(url: string, pattern: UrlPattern): boolean {
  if (pattern instanceof RegExp) {
    pattern.lastIndex = 0;
    return pattern.test(url);
  }
  if (/^https?:\/\//i.test(pattern)) return matchesGlob(url, pattern);
  try {
    const u = new URL(url);
    return matchesGlob(u.pathname + u.search, pattern);
  } catch {
    return false;
  }
}

export function matchesAny(url: string, patterns: UrlPattern[] | undefined): boolean {
  return patterns !== undefined && patterns.some((p) => matchesPattern(url, p));
}
