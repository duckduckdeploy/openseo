import { describe, expect, it } from 'vitest';
import { crawlSite } from './crawl';
import { limitNesting } from './nesting';

const same = (html: string) => expect(limitNesting(html)).toBe(html);

describe('limitNesting', () => {
  it('leaves ordinary pages alone, however long or loosely written', () => {
    same('<div><p>text</p></div>'.repeat(20_000));
    same(`<table>${'<tr><td>a<td>b'.repeat(5_000)}</table>`);
    same(`<ul>${'<li>item'.repeat(5_000)}</ul>`);
    same('<p>line<br><img src="a.png">'.repeat(5_000));
    same(`<svg>${'<path d="M0 0"/>'.repeat(5_000)}</svg>`);
    same(`<!-- ${'<div>'.repeat(5_000)} --><script>${'"<div>"+'.repeat(5_000)}</script><p>x</p>`);
  });

  it('cuts a page that nests too deeply, also behind tricks that hide it', () => {
    for (const unit of ['<div>', '<b>', '<div></x>', '<div/>', '<table><tr><td>', '<svg><p><path/><path/>', '<svg><g>', '<x-y>'])
      expect(limitNesting(unit.repeat(5_000)).length, unit).toBeLessThan(unit.length * 1_100);
  });

  it('takes one quick pass, whatever the page', () => {
    const started = performance.now();
    for (const unit of ['<!--', '<script>', '<svg ', '<', '</div>', '<div>']) limitNesting(unit.repeat(200_000));
    expect(performance.now() - started).toBeLessThan(1_500);
  });
});

it('reads a hostile page quickly and carries on with the crawl', async () => {
  const page = (body: string) => new Response(`<html><head><title>A page</title></head><body>${body}</body></html>`, { headers: { 'content-type': 'text/html' } });
  const started = performance.now();
  const result = await crawlSite({
    startUrl: 'https://example.com/',
    maxPages: 5,
    delayMs: 0,
    useSitemaps: false,
    resolveHost: async () => ['93.184.216.34'],
    fetch: async (url) => (new URL(url).pathname === '/' ? page(`<a href="/next">next</a>${'<div>'.repeat(300_000)}`) : page('<h1>Next</h1>')),
  });
  expect(result.pages.map((p) => [new URL(p.url).pathname, p.fetchClass, p.truncated])).toEqual([
    ['/', 'ok', true],
    ['/next', 'ok', false],
  ]);
  expect(performance.now() - started).toBeLessThan(3_000);
});
