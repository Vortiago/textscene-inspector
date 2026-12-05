import { XmlNodeType, XmlParser } from '../../../godot/project/xmlParser';
import { readVariant } from '../../../godot/variant/strToVar';
import { SECTION_READING } from '../../../godot/variant/tagReader';
import { castVariant } from '../../../godot/variant/variantCast';
import { fileFloatArgument } from '../../../godot/variant/variantParser';
import { VARIANT_TYPE } from '../../../godot/variant/variantType';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import { thorvgContentBox } from '../../../r3f/controls/native/text/svg/contentBox/contentBox';
import { strToFloat } from '../../../r3f/controls/native/text/svg/contentBox/strToFloat';
import { parseNumbersArray } from '../../../r3f/controls/native/text/svg/contentBox/svgNumbers';
import { parsedSvg } from '../../../r3f/controls/native/text/svg/parsedSvg';
import { svgRasterDimension } from '../../formats/image/imageSize';
import { NO_AREA, type Texture2DSize } from '../../texture2DSize';

// tvgSvgLoader.cpp:70-74,168-194
const LENGTH_UNITS: ReadonlyArray<readonly [string, number]> = [
  ['cm', 37.79528],
  ['mm', 3.779528],
  ['pt', 1.333333],
  ['pc', 16],
  ['in', 96],
];

interface Length {
  readonly value: number;
  readonly relative: boolean;
}

function length(raw: string, extent: number | undefined): Length {
  const number = strToFloat(raw).value;
  for (const [unit, factor] of LENGTH_UNITS) {
    if (raw.includes(unit)) return { value: Math.fround(number * Math.fround(factor)), relative: false };
  }
  if (!raw.includes('%')) return { value: number, relative: false };
  const ratio = Math.fround(number / 100);
  return { value: Math.fround(ratio * (extent ?? 1)), relative: extent === undefined };
}

function pictureSize(xml: string): Texture2DSize | null {
  const parser = new XmlParser(new TextEncoder().encode(xml));
  while (parser.read()) {
    if (parser.nodeType !== XmlNodeType.ELEMENT) continue;
    if (parser.nodeName !== 'svg') return NO_AREA;
    let view: Texture2DSize | undefined;
    let width: Length = { value: 1, relative: true };
    let height = width;
    // tvgSvgLoader.cpp:935-975,3977-4024
    for (const { name, value } of parser.attributes) {
      if (name === 'width') width = length(value, view?.x);
      if (name === 'height') height = length(value, view?.y);
      if (name === 'viewBox') {
        const [, , x, y] = parseNumbersArray(value.trim(), 0, 4).numbers;
        if (x !== undefined && y !== undefined && x >= 0 && y >= 0) view = { x, y };
      }
    }
    if (!view && (width.relative || height.relative)) {
      // tvgSvgSceneBuilder.cpp:885-903
      if (!parser.isEmpty && typeof DOMParser === 'undefined') return null;
      const root = !parser.isEmpty && parsedSvg(xml);
      const box = root && thorvgContentBox(root);
      view = box ? { x: box.width, y: box.height } : NO_AREA;
    }
    return {
      x: width.relative ? Math.fround(width.value * view!.x) : width.value,
      y: height.relative ? Math.fround(height.value * view!.y) : height.value,
    };
  }
  return NO_AREA;
}

export function dpiSizeAtLoad(properties: Readonly<Record<string, string>>): Texture2DSize | null {
  const raw = properties._source;
  if (!raw) return NO_AREA;
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed) return null;
  const source = castVariant(parsed.value, VARIANT_TYPE.STRING);
  if (source.type !== VARIANT_TYPE.STRING || !source.value) return NO_AREA;
  const picture = pictureSize(source.value);
  if (!picture || picture === NO_AREA) return picture;
  // dpi_texture.cpp:110-117,160-166,191-217
  let scale = 1;
  for (const [key, value] of propertyWrites(properties)) {
    if (key !== 'base_scale') continue;
    const next = fileFloatArgument(value);
    if (next !== undefined && next > 0) scale = Math.fround(next);
  }
  return { x: svgRasterDimension(picture.x, scale), y: svgRasterDimension(picture.y, scale) };
}
