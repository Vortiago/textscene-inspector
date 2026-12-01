/*
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  abs,
  clamp,
  cubeTexture,
  float,
  int,
  ivec2,
  max,
  mix,
  normalize,
  screenCoordinate,
  screenSize,
  sign,
  step,
  textureLoad,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { readAsStored } from '../../language/readAsStored.js';
import { perRenderer } from '../../pipeline/perRenderer.js';
import { passMesh } from '../../template/compute/emitComputePass.js';
import { drawPassMesh } from './octmapPasses.js';

type Vec2Node = ReturnType<typeof vec2>;

/** `oct_inc.glsl:2-7`. */
function octToVec3(e: Vec2Node) {
  const z = float(1).sub(abs(e.x)).sub(abs(e.y));
  const t = max(z.negate(), 0);
  return normalize(vec3(e.sub(sign(e).mul(t)), z));
}

/** `oct_inc.glsl:10-18`. */
function octToVec3WithBorder(uv: Vec2Node, borderSize: ReturnType<typeof float>) {
  const outward = uv.sub(0.5).mul(float(2).div(borderSize));
  const mask = step(vec2(1), abs(outward));
  const mirrored = clamp(outward, -1, 1).mul(2).sub(outward);
  return octToVec3(mix(mirrored, mirrored.negate(), mask.yx) as unknown as Vec2Node);
}

/** WebGL's `gl_FragCoord`, which three flips into its screen coordinate (r187 `ScreenNode.js:160`). */
const fragCoord = vec2(screenCoordinate.x, screenSize.y.sub(screenCoordinate.y));

/** A pass, and the texture node a draw points at its input, back at its placeholder after. */
interface CopyPass<Value extends THREE.Texture> {
  readonly mesh: THREE.Mesh;
  readonly source: TextureNode & { value: Value };
}

/** Points `pass` at `source` for one draw into `target`, so the pass outlives no bake's texture. */
function drawCopy<Value extends THREE.Texture>(
  gl: THREE.WebGLRenderer,
  pass: CopyPass<Value>,
  source: Value,
  target: THREE.WebGLRenderTarget
): void {
  const placeholder = pass.source.value;
  pass.source.value = source;
  try {
    drawPassMesh(gl, pass.mesh, target);
  } finally {
    pass.source.value = placeholder;
  }
}

/** A render target's cube, as three negates x of any other cube it reads (r187 `CubeTextureNode.js:113`). */
const RADIANCE_PLACEHOLDER = new THREE.WebGLCubeRenderTarget(1).texture;

const cubeToOctmapFor = perRenderer(() => {
  const size = uniform(1);
  const borderSize = uniform(1);
  const direction = octToVec3WithBorder(fragCoord.div(size) as unknown as Vec2Node, float(borderSize));
  const radiance = cubeTexture(RADIANCE_PLACEHOLDER, direction, float(0));
  const mesh = passMesh(vec4(radiance.rgb, 1) as unknown as Node);
  return { mesh, size, borderSize, source: radiance as unknown as CopyPass<THREE.CubeTexture>['source'] };
});

/** `cube_to_octmap.glsl:26-37`: the cube `radiance` into an octmap as wide as `target`. */
export function drawCubeToOctmap(
  gl: THREE.WebGLRenderer,
  radiance: THREE.CubeTexture,
  target: THREE.WebGLRenderTarget,
  borderSize: number
): void {
  const pass = cubeToOctmapFor(gl);
  pass.size.value = target.width;
  pass.borderSize.value = borderSize;
  drawCopy(gl, pass, radiance, target);
}

const radianceMipFor = perRenderer(() => {
  const mip = uniform(0, 'int');
  const rows = uniform(1, 'int');
  const row = rows.sub(1).sub(int(fragCoord.y));
  const layers = textureLoad(new THREE.DataArrayTexture(), ivec2(int(fragCoord.x), row), mip);
  // Set in place: `.depth()` clones, and three reads the flip and the bound array off the original.
  layers.depthNode = int(0);
  readAsStored(layers);
  const mesh = passMesh(layers as unknown as Node);
  return { mesh, mip, rows, source: layers as unknown as CopyPass<THREE.DataArrayTexture>['source'] };
});

/** Mip `mip` of layer 0 of `layers` into `target`, texel for texel, top row first. */
export function drawRadianceMip(
  gl: THREE.WebGLRenderer,
  layers: THREE.DataArrayTexture,
  mip: number,
  target: THREE.WebGLRenderTarget
): void {
  const pass = radianceMipFor(gl);
  pass.mip.value = mip;
  pass.rows.value = Math.max(layers.image.height >> mip, 1);
  drawCopy(gl, pass, layers, target);
}
