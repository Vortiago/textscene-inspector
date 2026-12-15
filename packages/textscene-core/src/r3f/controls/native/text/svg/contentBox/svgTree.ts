// Portions ported from ThorVG (MIT License). Copyright (c) 2020 - 2024 the ThorVG project.

/** A node ThorVG's loader builds from a tag: the attributes it read, and the nodes it built inside. */
export interface SvgNode {
  readonly localName: string;
  readonly parent: SvgNode | null;
  readonly children: readonly SvgNode[];
  readonly document: SvgDocument;
  getAttribute(name: string): string | null;
}

export interface SvgDocument {
  /** The first node in the document's order with this `id`, as `getElementById` finds it. */
  byId(id: string): SvgNode | null;
}

/** Whether `node` is `ancestor` or sits inside it. */
export function isWithin(node: SvgNode, ancestor: SvgNode): boolean {
  for (let at: SvgNode | null = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
}

// tvgSvgLoader.cpp:2250-2277
const GROUP_TAGS = ['defs', 'g', 'svg', 'mask', 'clipPath', 'style', 'symbol'];
const GRAPHICS_TAGS = [
  'use',
  'circle',
  'ellipse',
  'path',
  'polygon',
  'rect',
  'polyline',
  'line',
  'image',
  'text',
];
// tvgXmlParser.h:28-30
const XML_ENTITIES = ['&#10;', '&quot;', '&nbsp;', '&apos;', '&amp;', '&lt;', '&gt;', '&#035;', '&#039;'];
/** `char tagName[20]` in `_svgLoaderParserXmlOpen`: a longer name builds nothing. */
const TAG_NAME_CAPACITY = 20;

interface BuiltNode extends SvgNode {
  readonly children: BuiltNode[];
  readonly attributes: Map<string, string>;
}

// tvgSvgLoader.cpp:3355-3459, tvgXmlParser.cpp:371-460: rooted at the first `svg` tag, null for none.
export function svgTree(xml: string): SvgNode | null {
  let root: BuiltNode | null = null;
  const document: SvgDocument = { byId: (id) => root && foundById(root, id) };
  const build = (localName: string, parent: BuiltNode | null): BuiltNode => {
    const attributes = new Map<string, string>();
    const node: BuiltNode = {
      localName,
      parent,
      children: [],
      document,
      attributes,
      getAttribute: (name) => attributes.get(name) ?? null,
    };
    parent?.children.push(node);
    return node;
  };
  let hasStyle = false;
  const stack: BuiltNode[] = [];

  const open = (content: string, isEmpty: boolean) => {
    const parsed = tagOf(content);
    if (!parsed) return;
    const { name, attributes } = parsed;
    const parent = stack.at(-1) ?? root;
    if (GROUP_TAGS.includes(name)) {
      if (isEmpty) return;
      let node: BuiltNode | null = null;
      if (!root) {
        if (name !== 'svg') return;
        node = root = build(name, null);
      } else if (name === 'svg') {
        return;
      } else if (name === 'style') {
        if (!hasStyle) node = build(name, null);
        hasStyle = true;
      } else {
        node = build(name, parent);
      }
      if (!node) return;
      readAttributes(attributes, node.attributes);
      stack.push(node);
    } else if (GRAPHICS_TAGS.includes(name)) {
      const node = build(name, parent);
      readAttributes(attributes, node.attributes);
      // What a shape holds builds under a defs node outside the document.
      if (!isEmpty) stack.push(build('defs', null));
    }
  };

  const close = (content: string) => {
    const name = closedTagName(content);
    if (name === null) return;
    // `strncmp(tagName, tag, sz)`: a closing name pops for every tag it begins.
    if (GROUP_TAGS.some((tag) => tag.startsWith(name))) stack.pop();
    if (GRAPHICS_TAGS.some((tag) => tag.startsWith(name))) stack.pop();
  };

  const isRead = simpleXmlParse(xml, (type, content) => {
    if (type === 'close') close(content);
    else if (type !== 'other') open(content, type === 'openEmpty');
  });
  // `SvgLoader::run` builds nothing from text its parser gives up on.
  return isRead ? root : null;
}

/** `_findNodeById`: depth first, from the document down. */
function foundById(node: BuiltNode, id: string): BuiltNode | null {
  if (node.attributes.get('id') === id) return node;
  for (const child of node.children) {
    const found = foundById(child, id);
    if (found) return found;
  }
  return null;
}

function isSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\v' || char === '\f' || char === '\r';
}

/** The tag's name and the text of its attributes, or null for a name too long to build. */
function tagOf(content: string): { name: string; attributes: string } | null {
  // With no attributes, ThorVG scans on to the `>`, which an empty tag's `/` stands before.
  const attributesAt = findAttributesTag(content) ?? content.length;
  let size = attributesAt;
  while (size > 0 && isSpace(content[size - 1])) size--;
  if (size >= TAG_NAME_CAPACITY) return null;
  return { name: content.slice(0, size), attributes: content.slice(size) };
}

// tvgXmlParser.cpp:591-606
function findAttributesTag(content: string): number | null {
  for (let at = 0; at < content.length; at++) {
    if (!isSpace(content[at])) {
      if (content[at] === '=') return 0;
    } else {
      return unskipXmlEntities(content, at, 0);
    }
  }
  return null;
}

// tvgSvgLoader.cpp:3355-3369
function closedTagName(content: string): string | null {
  const start = skipWhiteSpace(content, 0, content.length);
  const end = content.indexOf('>', start);
  let size = (end < 0 ? content.length : end) - start;
  while (size > 0 && isSpace(content[start + size - 1])) size--;
  return content.slice(start, start + Math.min(size, TAG_NAME_CAPACITY - 1));
}

type XmlType = 'open' | 'openEmpty' | 'close' | 'other';

/** `simpleXmlParse` with `strip`, which hands `onTag` each tag's text: false for text it gives up on. */
function simpleXmlParse(xml: string, onTag: (type: XmlType, content: string) => void): boolean {
  const end = xml.length;
  let at = 0;
  while (at < end) {
    if (xml[at] !== '<') {
      const next = xml.indexOf('<', at);
      at = next < 0 ? end : next;
      continue;
    }
    if (at + 1 >= end) return false;
    const { type, offset } = xmlTypeAt(xml, at);
    const from = at + 1 + offset;
    const p =
      type === 'cdata'
        ? findSequenceEnd(xml, from, ']]>')
        : type === 'doctypeChild'
          ? xml.indexOf('>', from)
          : type === 'comment'
            ? findSequenceEnd(xml, from, '-->')
            : findEndTag(xml, from);
    if (p < 0) return false;
    if (xml[p] === '<' && type !== 'doctype') return false;
    let contentEnd = p;
    let tagType: XmlType = type === 'open' || type === 'close' ? type : 'other';
    if (type === 'open' && xml[p - 1] === '/') {
      tagType = 'openEmpty';
      contentEnd--;
    }
    if (type !== 'cdata') {
      const start = skipWhiteSpacesAndXmlEntities(xml, from, contentEnd);
      contentEnd = unskipWhiteSpacesAndXmlEntities(xml, contentEnd, start);
      onTag(tagType, xml.slice(start, contentEnd));
    }
    at = p + 1;
  }
  return true;
}

type TagKind = 'open' | 'close' | 'processing' | 'doctype' | 'cdata' | 'comment' | 'doctypeChild';

// tvgXmlParser.cpp:205-229
function xmlTypeAt(xml: string, at: number): { type: TagKind; offset: number } {
  const next = xml[at + 1];
  if (next === '/') return { type: 'close', offset: 1 };
  if (next === '?') return { type: 'processing', offset: 1 };
  if (next !== '!') return { type: 'open', offset: 0 };
  const after = xml[at + 9];
  if (at + 9 < xml.length && xml.startsWith('DOCTYPE', at + 2) && (after === '>' || isSpace(after)))
    return { type: 'doctype', offset: 8 };
  if (at + 11 < xml.length && xml.startsWith('[CDATA[', at + 2)) return { type: 'cdata', offset: 8 };
  if (at + 6 < xml.length && xml.startsWith('--', at + 2)) return { type: 'comment', offset: 3 };
  if (at + 2 < xml.length) return { type: 'doctypeChild', offset: 1 };
  return { type: 'open', offset: 0 };
}

/** The `>` or `<` that ends a tag, outside quotes, or -1. */
function findEndTag(xml: string, from: number): number {
  let inDouble = false;
  let inSingle = false;
  for (let at = from; at < xml.length; at++) {
    const char = xml[at];
    if (char === '"' && !inSingle) inDouble = !inDouble;
    if (char === "'" && !inDouble) inSingle = !inSingle;
    if (!inDouble && !inSingle && (char === '>' || char === '<')) return at;
  }
  return -1;
}

/** The last character of the first `sequence` from `from`, or -1. */
function findSequenceEnd(xml: string, from: number, sequence: string): number {
  const found = xml.indexOf(sequence, from);
  return found < 0 ? -1 : found + sequence.length - 1;
}

function skipWhiteSpace(text: string, at: number, end: number): number {
  while (at < end && isSpace(text[at])) at++;
  return at;
}

function unskipWhiteSpace(text: string, at: number, start: number): number {
  for (at--; at > start; at--) if (!isSpace(text[at])) break;
  return at + 1;
}

function skipXmlEntities(text: string, at: number, end: number): number {
  while (at < end && text[at] === '&') {
    const entity = XML_ENTITIES.find((candidate) => text.startsWith(candidate, at));
    if (!entity) break;
    at += entity.length;
  }
  return at;
}

function unskipXmlEntities(text: string, at: number, start: number): number {
  while (at > start && text[at - 1] === ';') {
    const entity = XML_ENTITIES.find(
      (candidate) => at - candidate.length > start && text.startsWith(candidate, at - candidate.length)
    );
    if (!entity) break;
    at -= entity.length;
  }
  return at;
}

function skipWhiteSpacesAndXmlEntities(text: string, at: number, end: number): number {
  for (;;) {
    const next = skipWhiteSpace(text, skipXmlEntities(text, skipWhiteSpace(text, at, end), end), end);
    if (next === at) return at;
    at = next;
  }
}

function unskipWhiteSpacesAndXmlEntities(text: string, at: number, start: number): number {
  for (;;) {
    const next = unskipWhiteSpace(
      text,
      unskipXmlEntities(text, unskipWhiteSpace(text, at, start), start),
      start
    );
    if (next === at) return at;
    at = next;
  }
}

/** `simpleXmlParseAttributes`: each key and value, entities dropped, into `into`. A later key wins. */
function readAttributes(text: string, into: Map<string, string>): void {
  const end = text.length;
  let at = 0;
  while (at < end) {
    const key = skipWhiteSpacesAndXmlEntities(text, at, end);
    if (key === end) return;
    let keyEnd = key;
    while (keyEnd < end && text[keyEnd] !== '=' && !isSpace(text[keyEnd])) keyEnd++;
    if (keyEnd === end) return;
    if (keyEnd === key) {
      at = keyEnd + 1;
      continue;
    }
    let value: number;
    if (text[keyEnd] === '=') value = keyEnd + 1;
    else {
      const equals = text.indexOf('=', keyEnd);
      if (equals < 0) return;
      value = equals + 1;
    }
    const name = text.slice(key, unskipXmlEntities(text, keyEnd, key));
    value = skipWhiteSpacesAndXmlEntities(text, value, end);
    if (value === end) return;
    let valueEnd: number;
    if (text[value] === '"' || text[value] === "'") {
      valueEnd = text.indexOf(text[value]!, value + 1);
      if (valueEnd < 0) return;
      value++;
    } else {
      valueEnd = value;
      while (valueEnd < end && !isSpace(text[valueEnd])) valueEnd++;
    }
    at = valueEnd + 1;
    value = skipWhiteSpacesAndXmlEntities(text, value, end);
    valueEnd = unskipWhiteSpacesAndXmlEntities(text, valueEnd, value);
    into.set(name, entitiesDropped(text, value, valueEnd));
  }
}

/** The copy loop of `simpleXmlParseAttributes`, which also copies the character an entity ends on. */
function entitiesDropped(text: string, from: number, to: number): string {
  let copied = '';
  for (let at = from; at < to; at++) {
    at = skipXmlEntities(text, at, to);
    copied += text[at] ?? '';
  }
  return copied;
}
