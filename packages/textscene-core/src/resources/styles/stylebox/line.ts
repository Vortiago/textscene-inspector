/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { colorOr } from '../../../utils/colorParser';
import { floatOr, intOr, boolOr } from '../../../parser/valueParsers';
import type { Rgba } from '../../../godot/math/math';
import { contentMarginOr } from './decode';

export interface StyleBoxLineData {
  color: Rgba;
  /** `style_box_line.h:36`, default `1`. */
  thickness: number;
  /** `style_box_line.h:37`, default `false`, independent of the owning widget's orientation. */
  vertical: boolean;
  /** `style_box_line.h:38`, default `1.0`. */
  growBegin: number;
  /** `style_box_line.h:39`, default `1.0`. */
  growEnd: number;
  /**
   * The effective margin (`StyleBox::get_margin`, `style_box.cpp:78-86`): the
   * authored `content_margin`, or `get_style_margin` when unset, never the raw `-1`.
   */
  margin: { left: number; top: number; right: number; bottom: number };
}

const CONTEXT = 'StyleBoxLine';

/** `style_box_line.h:34`: a bare `Color color;`, default-constructed opaque black. */
const DEFAULT_LINE_COLOR: Rgba = { r: 0, g: 0, b: 0, a: 1 };

type Side = 'left' | 'top' | 'right' | 'bottom';

/** `StyleBoxLine::get_style_margin` (`style_box_line.cpp:33-43`): half the thickness on the axis perpendicular to `vertical`, zero on the other. */
function styleMargin(side: Side, vertical: boolean, thickness: number): number {
  const half = thickness / 2;
  if (vertical) return side === 'left' || side === 'right' ? half : 0;
  return side === 'top' || side === 'bottom' ? half : 0;
}

/** {@link styleMargin} on every side. */
export function lineStyleMargin(vertical: boolean, thickness: number): StyleBoxLineData['margin'] {
  return {
    left: styleMargin('left', vertical, thickness),
    top: styleMargin('top', vertical, thickness),
    right: styleMargin('right', vertical, thickness),
    bottom: styleMargin('bottom', vertical, thickness),
  };
}

export function decodeStyleBoxLine(data: Readonly<Record<string, string>>): StyleBoxLineData {
  const thickness = intOr(data.thickness, 1, CONTEXT);
  const vertical = boolOr(data.vertical, false, CONTEXT);

  return {
    color: colorOr(data.color, DEFAULT_LINE_COLOR),
    thickness,
    vertical,
    growBegin: floatOr(data.grow_begin, 1, CONTEXT),
    growEnd: floatOr(data.grow_end, 1, CONTEXT),
    margin: {
      left: contentMarginOr(data.content_margin_left, styleMargin('left', vertical, thickness), CONTEXT),
      top: contentMarginOr(data.content_margin_top, styleMargin('top', vertical, thickness), CONTEXT),
      right: contentMarginOr(data.content_margin_right, styleMargin('right', vertical, thickness), CONTEXT),
      bottom: contentMarginOr(
        data.content_margin_bottom,
        styleMargin('bottom', vertical, thickness),
        CONTEXT
      ),
    },
  };
}
