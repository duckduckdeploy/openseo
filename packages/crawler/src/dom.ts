import { parse } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.Node;

/** How much of one element's content is read for its text. Real links and headings hold far less. */
const MAX_NODES = 5_000;
const MAX_CHARS = 20_000;

/** An element of a parsed page, with what the extractor needs to know about where it is. */
export interface PageElement {
  name: string;
  attr: (name: string) => string | undefined;
  inSvg: boolean;
  inBody: boolean;
  node: Node;
}

/** A node's children. A template keeps its own in a separate fragment. */
function childrenOf(node: Node): Node[] {
  if ('content' in node) return node.content.childNodes;
  return 'childNodes' in node ? node.childNodes : [];
}

/** Puts a node's children on a stack so that the first one comes off first. */
function pushChildren<T>(stack: T[], node: Node, wrap: (child: Node) => T): void {
  const children = childrenOf(node);
  for (let i = children.length - 1; i >= 0; i--) stack.push(wrap(children[i] as Node));
}

function attributesOf(node: Node): (name: string) => string | undefined {
  const attrs = 'attrs' in node ? node.attrs : [];
  // The last one wins: in SVG, `href` and `xlink:href` share a name.
  return (name) => attrs.findLast((attr) => attr.name === name)?.value;
}

/** Every element of the page, in the order it is written. Uses no recursion, so deep nesting cannot overflow the stack. */
export function parseElements(html: string): PageElement[] {
  const elements: PageElement[] = [];
  const stack: { node: Node; inSvg: boolean; inBody: boolean }[] = [{ node: parse(html), inSvg: false, inBody: false }];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const { node } = item;
    let { inSvg, inBody } = item;
    if ('tagName' in node) {
      inSvg ||= node.tagName === 'svg';
      elements.push({ name: node.tagName, attr: attributesOf(node), inSvg, inBody, node });
      inBody ||= node.tagName === 'body';
    }
    pushChildren(stack, node, (child) => ({ node: child, inSvg, inBody }));
  }
  return elements;
}

/** All text inside an element, except inside the tags in `skip`. */
export function fullText(element: PageElement | undefined, separator = '', skip?: Set<string>): string {
  const out: string[] = [];
  const stack: Node[] = element ? [element.node] : [];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.nodeName === '#text') out.push((node as DefaultTreeAdapterTypes.TextNode).value);
    else if (!skip?.has(node.nodeName.toLowerCase())) pushChildren(stack, node, (child) => child);
  }
  return out.join(separator);
}

/** The start of an element's text, and the first `alt` of an image in it. Bounded, as links can nest in SVG. */
export function label(element: PageElement): { text: string; alt: string } {
  let text = '';
  let alt: string | undefined;
  let nodes = 0;
  const stack: Node[] = [element.node];
  for (let node = stack.pop(); node && nodes < MAX_NODES && text.length < MAX_CHARS; node = stack.pop()) {
    nodes++;
    if (node.nodeName === '#text') text += (node as DefaultTreeAdapterTypes.TextNode).value.slice(0, MAX_CHARS);
    else if (node.nodeName === 'img') alt ??= attributesOf(node)('alt');
    pushChildren(stack, node, (child) => child);
  }
  return { text, alt: alt ?? '' };
}
