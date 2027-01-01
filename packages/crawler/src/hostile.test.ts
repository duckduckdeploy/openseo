import { describe, expect, it } from 'vitest';
import { hasDirective } from './analyse';
import { extractPage } from './extract';
import { looksLikeChallenge } from './fetch';
import { crawlSite } from './crawl';
import { limitNesting } from './nesting';
import { discoverSitemapUrls, parseRobots, DEFAULT_SITEMAP_LIMITS } from './robots';
import type { FetchContext } from './fetch';

const MB = 1024 * 1024;
const fill = (unit: string, size = 2 * MB) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
const timed = (run: () => unknown) => {
  const started = performance.now();
  run();
  return performance.now() - started;
};
const context = { url: 'https://example.com/', isInternal: () => true, normalize: {} } as unknown as Parameters<typeof extractPage>[1];

describe('pages made to stop the crawler', () => {
  it('looks for a captcha in one pass', () => {
    for (const unit of ['<script', '<', '<script>', '<svg><head>', ' ', '<a', '</script '])
      expect(timed(() => looksLikeChallenge(`px-captcha${fill(unit)}`)), unit).toBeLessThan(1_500);
  });

  it('still tells a captcha page from a page that mentions one', () => {
    const script = '<script src="/px-captcha.js">var long = "text";</script>';
    expect(looksLikeChallenge(`<html><head><title>x</title></head><body>${script}<p>Press and hold</p></body></html>`)).toBe(true);
    expect(looksLikeChallenge(`<html><body>${script}<p>${'Words people read. '.repeat(60)}</p></body></html>`)).toBe(false);
    expect(looksLikeChallenge(`<body>${script}<script>${'hidden words '.repeat(200)}</script></body>`)).toBe(true);
  });

  it('parses what is left of a page that multiplies or piles up tags', () => {
    const formatting = Array.from({ length: 900 }, (_, i) => `<b a=${i}>`).join('');
    const pages = {
      reopened: `<p>${formatting}${fill('<p>x', MB)}`,
      closed: `<p>${formatting}${fill('</p>x', MB)}`,
      attributes: `<div ${Array.from({ length: 200_000 }, (_, i) => `a${i}`).join(' ')}>`,
      endTag: `<div></div ${Array.from({ length: 200_000 }, (_, i) => `a${i}`).join(' ')}>`,
      svg: `<svg>${fill('<g ')}/>`,
      types: `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': Array.from({ length: 200_000 }, (_, i) => `T${i}`) })}</script>`,
    };
    for (const [name, html] of Object.entries(pages)) expect(timed(() => extractPage(limitNesting(html), context)), name).toBeLessThan(6_000);
  }, 40_000);

  it('leaves loosely written pages whole', () => {
    for (const html of [
      `${'<p><font color=red>line'.repeat(5)}${'<p>text <b>bold</b>'.repeat(4_000)}`,
      `<a href="?a>b" title='x > y'>${'<div>ok</div>'.repeat(3_000)}</a>`,
      `<div data-props="${'&quot;a&quot;:1, '.repeat(20_000)}"><p>x</p></div>`,
    ])
      expect(limitNesting(html)).toBe(html);
  });

  it('reads broken characters, deep nesting and nested links without failing', () => {
    expect(extractPage('<h1>a\uDC00\uDC00b</h1><a href="/x">x</a>', context).internalLinks.length).toBe(1);
    const deep = '<b>'.repeat(20_000) + '<a href="/x">x</a>';
    expect(timed(() => expect(extractPage(deep, context).internalLinks[0]?.anchor).toBe('x'))).toBeLessThan(3_000);
    const nested = `<svg>${'<a href="/x">'.repeat(990)}${'<g></g>t '.repeat(200_000)}`;
    expect(timed(() => extractPage(limitNesting(nested), context))).toBeLessThan(6_000);
  }, 20_000);

  it('reads links inside templates and takes an image name when a link has no text', () => {
    const page = extractPage('<template><a href="/t">in a template</a></template><a href="/i"><img src="/p.png" alt="Logo"></a>', context);
    expect(page.internalLinks.map((link) => link.anchor)).toEqual(['in a template', 'Logo']);
  });

  it('leaves out links with endless addresses', () => {
    const page = extractPage(`<a href="/ok">a</a><a href="/${'x'.repeat(3_000)}">b</a><a href="/${'/'.repeat(1_900)}x">c</a>`, context);
    expect(page.internalLinks.length).toBe(2);
  });
});

it('reads long robots rules in one pass', () => {
  for (const unit of [' ', '\n', ':', 'a ', 'a:']) expect(timed(() => hasDirective(`a${unit.repeat(200_000)}x\n`, 'noindex')), unit).toBeLessThan(500);
  expect([hasDirective('googlebot : noindex', 'noindex'), hasDirective('otherbot: noindex', 'noindex'), hasDirective('max-snippet: 1, none', 'noindex')]).toEqual([true, false, true]);
});

describe('robots.txt', () => {
  it('stores a bounded number of rules', () => {
    const agents = Array.from({ length: 5_000 }, (_, i) => `User-agent: bot${i}`).join('\n');
    const before = process.memoryUsage().heapUsed;
    const rules = parseRobots('https://example.com/robots.txt', `User-agent: *\nDisallow: /private\n\n${agents}\n${'Disallow: /x\n'.repeat(5_000)}`, 'OpenSEOBot');
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(100 * MB);
    expect([rules.isAllowed('https://example.com/private'), rules.isAllowed('https://example.com/x')]).toEqual([false, true]);
  });

  it('keeps every rule of a long ordinary file', () => {
    const text = `User-agent: *\n${Array.from({ length: 9_000 }, (_, i) => `Disallow: /p${i}/`).join('\n')}\nSitemap: https://example.com/s.xml`;
    const rules = parseRobots('https://example.com/robots.txt', text, 'OpenSEOBot');
    expect([rules.isAllowed('https://example.com/p8999/'), rules.sitemaps.length]).toEqual([false, 1]);
  });
});

it('stops reading sitemaps at their total size', async () => {
  const body = `<urlset>${'<url><loc>https://example.com/a</loc></url>'.repeat(100)}</urlset>`;
  const ctx = {
    fetch: async () => new Response(body, { headers: { 'content-type': 'application/xml' } }),
    guard: { assert: async () => ({ hostname: 'example.com', addresses: [] }) },
    throttle: { wait: async () => {}, run: async (_: string, f: () => unknown) => f() },
    userAgent: 'x', timeoutMs: 1_000, maxBodyBytes: MB, maxRedirects: 1,
  } as unknown as FetchContext;
  const seeds = Array.from({ length: 10 }, (_, i) => `https://example.com/s${i}.xml`);
  const found = await discoverSitemapUrls(seeds, ctx, { ...DEFAULT_SITEMAP_LIMITS, maxTotalBytes: body.length * 2 });
  expect([found.sitemaps.length, found.capped]).toEqual([2, true]);
});

it('ends a crawl whose pages hold too much', async () => {
  const result = await crawlSite({
    startUrl: 'https://example.com/',
    maxPages: 50,
    delayMs: 0,
    useSitemaps: false,
    maxKeptChars: 60_000,
    resolveHost: async () => ['93.184.216.34'],
    fetch: async (url) => {
      const n = Number(new URL(url).pathname.slice(2) || 0);
      return new Response(`<title>t</title><a href="/p${n + 1}">next</a><a href="/p${n + 2}">after</a>${Array.from({ length: 100 }, (_, i) => `<a href="https://other.example/${n}/${i}">link</a>`).join('')}`, { headers: { 'content-type': 'text/html' } });
    },
    checkExternalLinks: false,
  } as Parameters<typeof crawlSite>[0]);
  expect(result.summary.stoppedReason).toBe('size_limit');
  expect(result.pages.length).toBeLessThan(20);
});
