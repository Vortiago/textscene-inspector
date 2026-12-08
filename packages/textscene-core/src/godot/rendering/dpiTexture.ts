import { withoutTrailing } from '@textscene/utils/withoutTrailing';
import { CMP_EPSILON } from '../math/math.js';
import { XmlParser } from '../project/xmlParser.js';
import { stringToDouble } from '../string/string.js';
import { toFloat } from '../variant/variantCast.js';
import { stringify } from '../variant/variantStringify.js';
import type { VariantValue } from '../variant/variantValue.js';

export interface DpiTextureInput {
  readonly source: string;
  readonly scale: number;
}

// dpi_texture.cpp:95-117 sets the source and refuses nonpositive base scales.
export function dpiTextureInput(
  writes: Iterable<readonly [string, VariantValue | undefined]>
): DpiTextureInput | null {
  let source: string | undefined = '';
  let scale = 1;
  for (const [name, value] of writes) {
    if (name === '_source') source = value && stringify(value);
    if (name === 'base_scale' && value) {
      const next = Math.fround(toFloat(value, stringToDouble));
      if (!(next <= 0)) scale = next;
    }
  }
  return source === undefined ? null : { source, scale };
}

const tagEnd = /(?:[^<>"']|"[^"]*"|'[^']*')*[<>]/y;
const TRAILING_WHITESPACE = '\t\n\v\f\r ';
const encoder = new TextEncoder();

// tvgSvgLoader.cpp:3803-3838 scans complete opening tags until its first svg.
export function dpiSvgHeader({ source, scale }: DpiTextureInput): { tag: XmlParser; offset: number } | null {
  if (!Number.isFinite(scale) || Math.abs(scale) < Math.fround(CMP_EPSILON)) return null;
  let cursor = 0;
  while (cursor < source.length) {
    const offset = source.indexOf('<', cursor);
    if (offset < 0) return null;
    const delimiter = source.startsWith('<!--', offset)
      ? '-->'
      : source.startsWith('<![CDATA[', offset)
        ? ']]>'
        : undefined;
    if (delimiter) {
      const end = source.indexOf(delimiter, offset + (delimiter === '-->' ? 4 : 9));
      if (end < 0) return null;
      cursor = end + delimiter.length;
      continue;
    }
    tagEnd.lastIndex = offset + 1;
    const token = tagEnd.exec(source);
    if (!token) return null;
    cursor = tagEnd.lastIndex;
    if (token[0].endsWith('<') && !/^!DOCTYPE[\t-\r ]/.test(token[0])) return null;
    const body = token[0].slice(0, -1).replace(/^[\t-\r ]+/, '');
    if (/^[?!/]/.test(body)) continue;
    const content = withoutTrailing(body.replace(/\/$/, ''), TRAILING_WHITESPACE);
    const separator = content.search(/[\t-\r =]/);
    let name = withoutTrailing(body, TRAILING_WHITESPACE);
    if (separator >= 0) name = content[separator] === '=' ? '' : content.slice(0, separator);

    if (encoder.encode(name).length >= 20) return null;
    if (name === 'svg') {
      const tag = new XmlParser(encoder.encode('<' + token[0]));
      tag.read();
      return { tag, offset };
    }
  }
  return null;
}
