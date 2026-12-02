import type { StyleBoxFlatData } from '../../../r3f/controls/native/styleBoxFlat';
import type { StyleBoxLineData } from './line';
import type { StyleBoxTextureData } from './texture';
import { neutralStyleBox } from './decode';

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

// StyleBoxFlat and StyleBoxEmpty share the flat geometry.
export type ResolvedStyleBox = StyleBoxFlatData | StyleBoxLineBox | StyleBoxTextureBox;

export function isStyleBoxTexture(box: ResolvedStyleBox): box is StyleBoxTextureBox {
  return (box as StyleBoxTextureBox).styleBoxKind === 'texture';
}

export function isStyleBoxLine(box: ResolvedStyleBox): box is StyleBoxLineBox {
  return (box as StyleBoxLineBox).styleBoxKind === 'line';
}

// Built-in separators and authored lines share this shape for placement and drawing.
export function styleBoxLineBox(line: StyleBoxLineData): StyleBoxLineBox {
  return { ...neutralStyleBox(line.margin), styleBoxKind: 'line', line };
}

/** Wraps a `StyleBoxTextureData` in the shape a resolved override has. */
export function styleBoxTextureBox(texture: StyleBoxTextureData): StyleBoxTextureBox {
  return { ...neutralStyleBox(texture.contentMargin), styleBoxKind: 'texture', texture };
}
