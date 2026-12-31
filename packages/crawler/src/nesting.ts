/**
 * Elements a page may have open inside each other. Real pages stay under about a hundred. The HTML
 * parser and everything that walks its tree slow down with the square of the depth, and then
 * overflow the stack, so a small page made of nested tags could stop the whole server.
 */
export const MAX_NESTING = 1000;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Closed by the next one of their kind, so pages may leave them open by the thousand without nesting them. */
const IMPLIED_END = new Set(['p', 'li', 'dt', 'dd', 'td', 'th', 'tr', 'tbody', 'thead', 'tfoot', 'colgroup', 'caption', 'option', 'optgroup', 'rp', 'rt', 'html', 'head', 'body']);
/** Their content is text: tags inside do not open anything. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);
/** Common elements that only exist inside SVG, where `<path/>` closes itself. */
const SVG_ROOT = new Set(['svg', 'math']);
/** HTML starts again inside these, or ends the SVG around them. */
const LEAVES_SVG = /^(?:foreignobject|desc|annotation-xml|m[inos]|mtext|div|span|p|ul|ol|li|dl|dt|dd|table|h[1-6]|a?b|big|blockquote|body|br|center|code|em|embed|head|hr|i|img|listing|menu|meta|nobr|pre|ruby|s|small|strong|strike|sub|sup|tt|u|var)$/;

/**
 * The HTML up to the tag that opens too many elements inside each other, or all of it. One pass
 * over the text, before it is parsed. It may count a little high (for example unclosed formatting
 * tags), never low, which is why the limit is far above what pages use.
 */
export function limitNesting(html: string, max = MAX_NESTING): string {
  const open = new Map<string, number>();
  let depth = 0;
  let svg = false;
  const tag = /<(\/?)([a-z][^\s/>]*)|<!--/gi;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    if (match[2] === undefined) {
      const end = html.indexOf('-->', match.index + 2);
      if (end === -1) return html;
      tag.lastIndex = end + 3;
      continue;
    }
    const name = match[2].toLowerCase();
    if (match[1]) {
      const count = open.get(name) ?? 0;
      if (count > 0) {
        open.set(name, count - 1);
        depth--;
      }
      if (SVG_ROOT.has(name)) svg = false;
      continue;
    }
    if (SVG_ROOT.has(name)) svg = true;
    else if (svg && LEAVES_SVG.test(name)) svg = false;
    if (!svg && RAW_TEXT.has(name)) {
      const close = new RegExp(`</${name}`, 'gi');
      close.lastIndex = tag.lastIndex;
      const end = close.exec(html);
      if (!end) return html;
      tag.lastIndex = end.index;
      continue;
    }
    if (!svg && (VOID.has(name) || IMPLIED_END.has(name))) continue;
    if (svg) {
      const end = html.indexOf('>', tag.lastIndex);
      if (end === -1) return html;
      if (html[end - 1] === '/') continue;
    }
    open.set(name, (open.get(name) ?? 0) + 1);
    if (++depth > max) return html.slice(0, match.index);
  }
  return html;
}
