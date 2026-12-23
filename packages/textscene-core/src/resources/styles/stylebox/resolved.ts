import type { StyleBoxFlatData } from '../../../r3f/controls/native/styleBoxFlat';
import type { StyleBoxLineData } from './line';
import type { StyleBoxTextureData } from './texture';
import { VECTOR2_ZERO } from '../../../godot/math/vector';

const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 };

/** A `StyleBoxEmpty`, which a `Ref<StyleBoxFlat>` cast refuses where a clear StyleBoxFlat passes. */
export interface StyleBoxEmptyBox extends StyleBoxFlatData {
  styleBoxKind: 'empty';
}

// The flat core carries layout margins and draws nothing when a painter does not handle the box's kind.
export interface StyleBoxLineBox extends StyleBoxFlatData {
  styleBoxKind: 'line';
  line: StyleBoxLineData;
}

/** A resolved `theme_override_styles/*` slot naming a `StyleBoxTexture`. */
export interface StyleBoxTextureBox extends StyleBoxFlatData {
  styleBoxKind: 'texture';
  texture: StyleBoxTextureData;
}

export type ResolvedStyleBox = StyleBoxFlatData | StyleBoxEmptyBox | StyleBoxLineBox | StyleBoxTextureBox;

/** @canonical Whether Godot's cast of a StyleBox to `Ref<StyleBoxFlat>` holds */
export function isStyleBoxFlat(box: ResolvedStyleBox): boolean {
  return !('styleBoxKind' in box);
}

export function isStyleBoxTexture(box: ResolvedStyleBox): box is StyleBoxTextureBox {
  return (box as StyleBoxTextureBox).styleBoxKind === 'texture';
}

export function isStyleBoxLine(box: ResolvedStyleBox): box is StyleBoxLineBox {
  return (box as StyleBoxLineBox).styleBoxKind === 'line';
}

/** The flat core of a box of another kind: its margins, and nothing for `styleBoxFlatGeometry` to draw. */
function neutralStyleBox(contentMargin: StyleBoxFlatData['contentMargin']): StyleBoxFlatData {
  return {
    bgColor: TRANSPARENT,
    borderColor: TRANSPARENT,
    borderWidth: { left: 0, top: 0, right: 0, bottom: 0 },
    cornerRadius: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    expandMargin: { left: 0, top: 0, right: 0, bottom: 0 },
    contentMargin,
    drawCenter: false,
    borderBlend: false,
    antiAliased: false,
    aaSize: 1,
    cornerDetail: 1,
    skew: VECTOR2_ZERO,
    shadowColor: TRANSPARENT,
    shadowSize: 0,
    shadowOffset: VECTOR2_ZERO,
  };
}

/** @canonical A resolved `StyleBoxEmpty`, which holds only its content margins */
export function styleBoxEmptyBox(contentMargin: StyleBoxFlatData['contentMargin']): StyleBoxEmptyBox {
  return { ...neutralStyleBox(contentMargin), styleBoxKind: 'empty' };
}

// Built-in separators and authored lines share this shape for placement and drawing.
export function styleBoxLineBox(line: StyleBoxLineData): StyleBoxLineBox {
  return { ...neutralStyleBox(line.margin), styleBoxKind: 'line', line };
}

/** Wraps a `StyleBoxTextureData` in the shape a resolved override has. */
export function styleBoxTextureBox(texture: StyleBoxTextureData): StyleBoxTextureBox {
  return { ...neutralStyleBox(texture.contentMargin), styleBoxKind: 'texture', texture };
}
