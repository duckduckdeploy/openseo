/**
 * Limits on what is handed to the HTML parser. Real pages stay far below all of them. The parser and
 * everything that walks its tree slow down with the square of the nesting depth or of a tag's
 * attributes, and repeat every unclosed formatting tag in each new block, so without limits a small
 * hostile page could stop the process.
 */
export const MAX_NESTING = 1000;
/** Attributes on one tag. */
export const MAX_ATTRIBUTES = 2000;
/** Elements the parser may add by itself, by reopening formatting tags a page left open. */
export const MAX_REOPENED = 100_000;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Closed by the next one of their kind, so pages may leave them open by the thousand without nesting them. */
const IMPLIED_END = new Set(['p', 'li', 'dt', 'dd', 'td', 'th', 'tr', 'tbody', 'thead', 'tfoot', 'colgroup', 'caption', 'option', 'optgroup', 'rp', 'rt', 'html', 'head', 'body']);
/** Their content is text: tags inside do not open anything. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);
/** Left open, these are opened again inside every following block. */
const FORMATTING = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u']);
/** The parser reopens at most this many with the same name and attributes. */
const SAME_FORMATTING = 3;
/** Common elements that only exist inside SVG, where `<path/>` closes itself. */
const SVG_ROOT = new Set(['svg', 'math']);
/** HTML starts again inside these, or ends the SVG around them. */
const LEAVES_SVG = /^(?:foreignobject|desc|annotation-xml|m[inos]|mtext|div|span|p|ul|ol|li|dl|dt|dd|table|h[1-6]|a?b|big|blockquote|body|br|center|code|em|embed|head|hr|i|img|listing|menu|meta|nobr|pre|ruby|s|small|strong|strike|sub|sup|tt|u|var)$/;

const SPACE = /\s/;

/** Where the tag whose name ends at `from` closes (the index of its `>`), and how many attributes it has. */
function tagEnd(html: string, from: number): { end: number; attributes: number } {
  let attributes = 0;
  let i = from;
  while (i < html.length) {
    const c = html[i] as string;
    if (c === '>') return { end: i, attributes };
    if (c === '/' || SPACE.test(c)) {
      i++;
      continue;
    }
    // A name: up to a space, "/", ">" or "=" (which may start one).
    attributes++;
    i++;
    while (i < html.length && !/[\s/>=]/.test(html[i] as string)) i++;
    let value = i;
    while (value < html.length && SPACE.test(html[value] as string)) value++;
    if (html[value] !== '=') continue;
    i = value + 1;
    while (i < html.length && SPACE.test(html[i] as string)) i++;
    const quote = html[i];
    if (quote === '"' || quote === "'") {
      const close = html.indexOf(quote, i + 1);
      if (close === -1) return { end: -1, attributes };
      i = close + 1;
    } else {
      while (i < html.length && !/[\s>]/.test(html[i] as string)) i++;
    }
  }
  return { end: -1, attributes };
}

/**
 * The HTML up to the tag that goes over a limit, or all of it. One pass over the text, before it is
 * parsed. It may count a little high, never low, which is why the limits are far above what pages use.
 */
export function limitNesting(html: string, max = MAX_NESTING): string {
  const open = new Map<string, number>();
  /** Formatting tags left open: their text by name, newest last, and how often each text is open. */
  const formatting = new Map<string, string[]>();
  const sameOpen = new Map<string, number>();
  let reopens = 0;
  let reopened = 0;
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
    const { end, attributes } = tagEnd(html, tag.lastIndex);
    // The page ends inside this tag, so it opens nothing.
    if (attributes > MAX_ATTRIBUTES) return html.slice(0, match.index);
    if (end === -1) return html;
    tag.lastIndex = end + 1;
    const name = match[2].toLowerCase();
    if (!FORMATTING.has(name) && !VOID.has(name)) {
      reopened += reopens;
      if (reopened > MAX_REOPENED) return html.slice(0, match.index);
    }
    if (match[1]) {
      const count = open.get(name) ?? 0;
      if (count > 0) {
        open.set(name, count - 1);
        depth--;
      }
      const text = formatting.get(name)?.pop();
      if (text !== undefined) {
        const same = (sameOpen.get(text) ?? 1) - 1;
        sameOpen.set(text, same);
        if (same < SAME_FORMATTING) reopens--;
      }
      if (SVG_ROOT.has(name)) svg = false;
      continue;
    }
    if (SVG_ROOT.has(name)) svg = true;
    else if (svg && LEAVES_SVG.test(name)) svg = false;
    if (!svg && RAW_TEXT.has(name)) {
      const close = new RegExp(`</${name}`, 'gi');
      close.lastIndex = tag.lastIndex;
      const found = close.exec(html);
      if (!found) return html;
      tag.lastIndex = found.index;
      continue;
    }
    if (!svg && (VOID.has(name) || IMPLIED_END.has(name))) continue;
    if (svg && html[end - 1] === '/') continue;
    if (FORMATTING.has(name)) {
      const text = html.slice(match.index, end).toLowerCase();
      const list = formatting.get(name);
      if (list) list.push(text);
      else formatting.set(name, [text]);
      const same = (sameOpen.get(text) ?? 0) + 1;
      sameOpen.set(text, same);
      if (same <= SAME_FORMATTING) reopens++;
    }
    open.set(name, (open.get(name) ?? 0) + 1);
    if (++depth > max) return html.slice(0, match.index);
  }
  return html;
}
