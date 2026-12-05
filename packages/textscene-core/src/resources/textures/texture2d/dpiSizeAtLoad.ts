import { dpiSvgHeader, dpiTextureInput, type DpiTextureInput } from '../../../godot/rendering/dpiTexture';
import { readVariant } from '../../../godot/variant/strToVar';
import { SECTION_READING } from '../../../godot/variant/tagReader';
import type { VariantValue } from '../../../godot/variant/variantValue';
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

function* dpiWrites(
  properties: Readonly<Record<string, string>>
): Generator<readonly [string, VariantValue | undefined]> {
  for (const [name, raw] of propertyWrites(properties)) {
    if (name !== '_source' && name !== 'base_scale') continue;
    const parsed = readVariant(raw, SECTION_READING);
    yield [name, 'value' in parsed ? parsed.value : undefined];
  }
}

export function dpiSizeAtLoad(properties: Readonly<Record<string, string>>): Texture2DSize | null {
  const input = dpiTextureInput(dpiWrites(properties));
  return input && dpiTextureSize(input);
}

export function dpiTextureSize(input: DpiTextureInput): Texture2DSize | null {
  const header = dpiSvgHeader(input);
  if (!header) return NO_AREA;
  const { tag, offset } = header;
  let view: Texture2DSize | undefined;
  let width: Length = { value: 1, relative: true };
  let height = width;
  // tvgSvgLoader.cpp:935-975,3977-4024
  for (const { name, value } of tag.attributes) {
    if (name === 'width') width = length(value, view?.x);
    if (name === 'height') height = length(value, view?.y);
    if (name === 'viewBox') {
      const [, , x, y] = parseNumbersArray(value.trim(), 0, 4).numbers;
      if (x !== undefined && y !== undefined && x >= 0 && y >= 0) view = { x, y };
    }
  }
  if (!view && (width.relative || height.relative)) {
    // tvgSvgSceneBuilder.cpp:885-903
    if (!tag.isEmpty && typeof DOMParser === 'undefined') return null;
    const root = !tag.isEmpty && parsedSvg(input.source.slice(offset));
    const box = root && thorvgContentBox(root);
    view = box ? { x: box.width, y: box.height } : NO_AREA;
  }
  const x = width.relative ? Math.fround(width.value * view!.x) : width.value;
  const y = height.relative ? Math.fround(height.value * view!.y) : height.value;
  return { x: svgRasterDimension(x, input.scale), y: svgRasterDimension(y, input.scale) };
}
