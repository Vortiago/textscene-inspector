/**
 * The basis of a particle the copy shader turns for `transform_align` (`particles_copy.glsl:156-195`):
 * to face the camera, to follow the velocity, or both.
 *
 * Derived from Godot Engine (`servers/rendering/renderer_rd/shaders/particles_copy.glsl`), used
 * under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 *   Permission is hereby granted, free of charge, to any person obtaining
 *   a copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to
 *   the following conditions:
 *
 *   The above copyright notice and this permission notice shall be
 *   included in all copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 *   EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 *   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 *   IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 *   CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 *   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 *   SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * See THIRD-PARTY-NOTICES.md.
 */
import { GpuTransformAlign } from '../../../godot/scene/particles3d';
import {
  crossInto,
  dot,
  length,
  normalizeInto,
  scaleInto,
  setFloat3,
  subtractInto,
  type Float3,
} from './float3';

/** A basis as its three columns. */
export type Columns = [Float3, Float3, Float3];

/** What the alignment reads of the view, in the space the particles simulate in. */
export interface AlignView {
  /** The sort direction: the camera's +Z axis (`sort_direction`). */
  direction: Float3;
  /** The camera's +Y axis (`align_up`). */
  up: Float3;
}

/**
 * Turns `columns` in place for `transformAlign`, given the particle's `velocity`.
 * @perFrame
 */
export function alignColumns(
  transformAlign: number,
  columns: Columns,
  velocity: Float3,
  view: AlignView | null
): void {
  if (transformAlign === GpuTransformAlign.Y_TO_VELOCITY) return yToVelocity(columns, velocity);
  if (!view) return;
  switch (transformAlign) {
    case GpuTransformAlign.Z_BILLBOARD:
      return facing(columns, view);
    case GpuTransformAlign.Z_BILLBOARD_Y_TO_VELOCITY:
      return facingAlongScreenVelocity(columns, velocity, view);
  }
}

/** Scratch of one turn, overwritten by the next. */
const across: Float3 = [0, 0, 0];
const along: Float3 = [0, 0, 0];
const onScreen: Float3 = [0, 0, 0];

/**
 * `local = mat3(normalize(cross(up, dir)), up, dir)` then `local * basis`.
 * @perFrame
 */
function facing(columns: Columns, { direction, up }: AlignView): void {
  normalizeInto(across, crossInto(across, up, direction));
  for (let index = 0; index < 3; index++) {
    const column = columns[index]!;
    const x = column[0];
    const y = column[1];
    const z = column[2];
    for (let row = 0; row < 3; row++) column[row] = across[row]! * x + up[row]! * y + direction[row]! * z;
  }
}

/**
 * Y along the velocity (its own Y at rest), X across it, Z to the world Z, each at the mean scale.
 * @perFrame
 */
function yToVelocity(columns: Columns, velocity: Float3): void {
  const meanScale = (length(columns[0]) + length(columns[1]) + length(columns[2])) / 3;
  const up = normalizeInto(along, length(velocity) > 0 ? velocity : columns[1]);
  normalizeInto(across, crossInto(across, up, columns[2]));
  scaleInto(columns[0], across, meanScale);
  scaleInto(columns[1], up, meanScale);
  setFloat3(columns[2], 0, 0, meanScale);
}

/**
 * Z to the camera and Y along the velocity on screen, each axis at its own length.
 * @perFrame
 */
function facingAlongScreenVelocity(columns: Columns, velocity: Float3, { direction, up }: AlignView): void {
  const lengthX = length(columns[0]);
  const lengthY = length(columns[1]);
  const lengthZ = length(columns[2]);
  subtractInto(onScreen, velocity, scaleInto(along, direction, dot(direction, velocity)));
  const screenUp = normalizeInto(along, length(onScreen) === 0 ? up : onScreen);
  normalizeInto(across, crossInto(across, screenUp, direction));
  scaleInto(columns[0], across, lengthX);
  scaleInto(columns[1], screenUp, lengthY);
  scaleInto(columns[2], direction, lengthZ);
}
