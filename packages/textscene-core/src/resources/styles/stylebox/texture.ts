/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { ScopedReference } from '../../reading/scopedReference';
import { colorOr } from '../../../utils/colorParser';
import { floatOr, intOr, boolOr, parseOptionalRect2, type Rect2Value } from '../../../parser/valueParsers';
import type { Rgba } from '../../../godot/math/math';
import { contentMarginOr, expandMarginOf } from './decode';
import { AxisStretchMode, axisStretchModeOf } from '../../../godot/scene/gui';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

export interface StyleBoxTextureData {
  texture: ScopedReference | null;
  /**
   * `texture_margin_*` (`style_box_texture.h`), default `0`: the raw margin the
   * nine-patch samples with (`style_box_texture.cpp:178-179`). It never moves
   * with an authored `content_margin_*`.
   */
  margin: { left: number; top: number; right: number; bottom: number };
  /**
   * `StyleBox::get_margin` (`style_box.cpp:78-86`): the authored
   * `content_margin_<side>`, or, when unset, `texture_margin[side]`
   * (`style_box_texture.cpp:33-36`). The drawn nine-patch never uses it.
   */
  contentMargin: { left: number; top: number; right: number; bottom: number };
  /** `expand_margin_*`, default `0`. */
  expandMargin: { left: number; top: number; right: number; bottom: number };
  /** `region_rect`: `undefined` or all-zero means the whole texture. */
  regionRect: Rect2Value | undefined;
  axisStretchHorizontal: EnumValue<typeof AxisStretchMode>;
  axisStretchVertical: EnumValue<typeof AxisStretchMode>;
  /** `draw_center`, default `true`. */
  drawCenter: boolean;
  /** `modulate_color`, default `Color(1, 1, 1, 1)`. */
  modulateColor: Rgba;
}

const CONTEXT = 'StyleBoxTexture';
const DEFAULT_MODULATE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

export function decodeStyleBoxTexture(
  data: Readonly<Record<string, string>>,
  texture: ScopedReference | null
): StyleBoxTextureData {
  const margin = {
    left: floatOr(data.texture_margin_left, 0, CONTEXT),
    top: floatOr(data.texture_margin_top, 0, CONTEXT),
    right: floatOr(data.texture_margin_right, 0, CONTEXT),
    bottom: floatOr(data.texture_margin_bottom, 0, CONTEXT),
  };

  return {
    texture,
    margin,
    contentMargin: {
      left: contentMarginOr(data.content_margin_left, margin.left, CONTEXT),
      top: contentMarginOr(data.content_margin_top, margin.top, CONTEXT),
      right: contentMarginOr(data.content_margin_right, margin.right, CONTEXT),
      bottom: contentMarginOr(data.content_margin_bottom, margin.bottom, CONTEXT),
    },
    expandMargin: expandMarginOf(data, CONTEXT),
    regionRect: parseOptionalRect2(data.region_rect, `${CONTEXT} region_rect`),
    axisStretchHorizontal: axisStretchModeOf(
      intOr(data.axis_stretch_horizontal, AxisStretchMode.STRETCH, CONTEXT)
    ),
    axisStretchVertical: axisStretchModeOf(
      intOr(data.axis_stretch_vertical, AxisStretchMode.STRETCH, CONTEXT)
    ),
    drawCenter: boolOr(data.draw_center, true, CONTEXT),
    modulateColor: colorOr(data.modulate_color, DEFAULT_MODULATE),
  };
}
