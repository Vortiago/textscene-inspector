/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  clamp,
  float,
  int,
  ivec2,
  mix,
  screenCoordinate,
  screenSize,
  select,
  texture,
  textureLoad,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import type { Node, TextureNode, UniformNode } from 'three/webgpu';
import type { Float } from '../../tslTypes.js';
import { perObject } from '@textscene/utils/perObject';
import { readAsStored } from '../../language/readAsStored.js';
import { passMesh } from '../../template/compute/emitComputePass.js';
import { drawPassMesh } from '../../template/compute/drawCompute.js';

/** `WEIGHTS` (`screen_space_reflection_filter.glsl:20-27`). */
const WEIGHTS = [
  0.07130343198685299, 0.1315141208431224, 0.18987923288883812, 0.21460642856237303, 0.18987923288883812,
  0.1315141208431224, 0.07130343198685299,
];

/** The taps each side of a texel, and the rows the blur down reads past each edge of the level. */
export const FILTER_RADIUS = (WEIGHTS.length - 1) / 2;

/** The operations the blur takes from a TSL node: three's types tell scalars and vectors apart by builder. */
interface Operand extends Node {
  readonly w: Operand;
  add(other: Operand): Operand;
  mul(other: Operand): Operand;
  div(other: Operand): Operand;
  greaterThan(other: number): Operand;
}

/** `apply_gaus_horz` and `apply_gaus_vert` (`:33-101`): the taps, each weighted by its validity. */
function blurred(tap: (offset: number) => Operand, mipLevel: UniformNode<'int', number>): Node {
  const floor = clamp(float(mipLevel).mul(0.2), 0, 1);
  const taps = WEIGHTS.map((each, index) => {
    const texel = tap(index - FILTER_RADIUS);
    const weight = float(each)
      .mul(mix(floor, float(1), texel.w as unknown as Float))
      .toVar() as unknown as Operand;
    return { texel, weight };
  });
  const [first, ...rest] = taps;
  const sum = rest.reduce(
    (total, { texel, weight }) => total.add(texel.mul(weight)),
    first!.texel.mul(first!.weight)
  );
  const weight = rest.reduce((total, each) => total.add(each.weight), first!.weight);
  return select(
    weight.greaterThan(0) as unknown as Parameters<typeof select>[0],
    sum.div(weight),
    vec4(0)
  ) as unknown as Node;
}

/** The pixel a pass draws, its row as stored: three flips the coordinate (r187 `ScreenNode.js:160`). */
const drawnPixel = () => ivec2(int(screenCoordinate.x), int(screenSize.y.sub(screenCoordinate.y)));

const placeholder = () => new THREE.Texture();

const acrossPassFor = perObject(() => {
  const mipLevel = uniform(1, 'int');
  const size = uniform(new THREE.Vector2(1, 1));
  const source = texture(placeholder());
  readAsStored(source);
  const pixel = drawnPixel().sub(ivec2(0, FILTER_RADIUS));
  const sample = (offset: number) =>
    source
      .sample(
        vec2(pixel.add(ivec2(offset, 0)))
          .add(0.5)
          .div(size)
      )
      .level(float(0)) as unknown as Operand;
  return { mesh: passMesh(blurred(sample, mipLevel)), mipLevel, size, source };
});

const downPassFor = perObject(() => {
  const mipLevel = uniform(1, 'int');
  const pixel = drawnPixel();
  const across = textureLoad(placeholder(), pixel);
  readAsStored(across);
  const tap = (offset: number) =>
    across.load(pixel.add(ivec2(0, offset + FILTER_RADIUS))) as unknown as Operand;
  return { mesh: passMesh(blurred(tap, mipLevel)), mipLevel, across };
});

/** Draws with `texture`'s value `value`, then puts back the placeholder the pass was built with. */
function withTexture(texture: TextureNode, value: THREE.Texture, draw: () => void): void {
  const built = texture.value;
  texture.value = value;
  try {
    draw();
  } finally {
    texture.value = built;
  }
}

/**
 * `screen_space_reflection_filter.glsl` as a blur across, then down: Godot's shared caches hold the same
 * sums, and two draws cost less than its fill and two phases. `across` holds `dest`'s rows and the
 * `FILTER_RADIUS` past each edge, at the 32 bits of Godot's cache.
 */
export function drawSeparableFilter(
  gl: THREE.WebGLRenderer,
  { source, across, dest, mip }: SeparableFilterLevel
): void {
  const acrossPass = acrossPassFor(gl);
  acrossPass.mipLevel.value = mip;
  acrossPass.size.value.set(dest.width, dest.height);
  withTexture(acrossPass.source, source, () => drawPassMesh(gl, acrossPass.mesh, across));
  const downPass = downPassFor(gl);
  downPass.mipLevel.value = mip;
  withTexture(downPass.across, across.texture, () => drawPassMesh(gl, downPass.mesh, dest));
}

/** One level of the roughness chain: blurred from `source`, the level before, into `dest`. */
export interface SeparableFilterLevel {
  readonly source: THREE.Texture;
  readonly across: THREE.WebGLRenderTarget;
  readonly dest: THREE.WebGLRenderTarget;
  readonly mip: number;
}
