/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  ssaoDepthLinearize,
  type SsaoDownsampleMode,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type { StoredImage } from '../../template/compute/tiledDispatch.js';
import { groupsOf } from '../dispatchShapes.js';
import { effectDispatch } from '../effectDispatch.js';
import { drawGodotDepth } from '../godotDepth.js';
import type { ScreenSpaceDepthBuffers } from './screenSpaceDepthBuffers.js';

/** `ss_effects.cpp:57-63`, by the downsample's mode and whether it reads every fourth texel. */
const DOWNSAMPLE_DEFINES: Record<SsaoDownsampleMode, string> = {
  plain: '\n',
  halfBuffers: '\n#define USE_HALF_BUFFERS\n',
  mips: '\n#define GENERATE_MIPS\n',
  fullMips: '\n#define GENERATE_MIPS\n#define GENERATE_FULL_MIPS\n',
};

const downsampleFor = (defines: string) => effectDispatch('effects/ss_effects_downsample.glsl', defines);

const DOWNSAMPLES = Object.fromEntries(
  Object.entries(DOWNSAMPLE_DEFINES).map(([mode, defines]) => [
    mode,
    { fullSize: downsampleFor(defines), halfSize: downsampleFor(`${defines}#define USE_HALF_SIZE\n`) },
  ])
) as Record<
  SsaoDownsampleMode,
  { fullSize: ReturnType<typeof downsampleFor>; halfSize: ReturnType<typeof downsampleFor> }
>;

/**
 * `downsample_depth` of the frame's `depth`, seen through `projection`, into `buffers.linearDepth`
 * (`ss_effects.cpp:502-626`).
 */
export function downsampleDepth(
  gl: THREE.WebGLRenderer,
  buffers: ScreenSpaceDepthBuffers,
  depth: THREE.Texture,
  projection: THREE.Matrix4
): void {
  const { mode, isHalfSize } = buffers.downsample;
  const dispatch = DOWNSAMPLES[mode][isHalfSize ? 'halfSize' : 'fullSize'](gl);
  const { width, height } = buffers.shape;
  drawGodotDepth(gl, depth, buffers.frameDepth);
  const { z_near, z_far, isOrthogonal } = ssaoDepthLinearize(projection.elements);
  const values = {
    source_depth: buffers.frameDepth.texture,
    'params.z_near': z_near,
    'params.z_far': z_far,
    'params.orthogonal': isOrthogonal,
    'params.pixel_size': new THREE.Vector2(1 / width, 1 / height),
    'params.radius_sq': 1,
  };
  const { width: levelWidth, height: levelHeight } = buffers.linearDepth;
  dispatch.run(gl, groupsOf({ width: levelWidth, height: levelHeight }), values, depthLevels(buffers));
}

/** `dest_image0` and each mip's `dest_image<n>`, a level of the linear depth (`ss_effects.cpp:558-566`). */
function depthLevels({ linearDepth, downsample }: ScreenSpaceDepthBuffers): Map<string, StoredImage> {
  const levels = Array.from({ length: 1 + downsample.mipLevels }, (_, mip): [string, StoredImage] => {
    const size = [Math.max(1, linearDepth.width >> mip), Math.max(1, linearDepth.height >> mip)] as const;
    return [`dest_image${mip}`, { target: linearDepth, size, mip }];
  });
  return new Map(levels);
}

/**
 * Runs `read` with the linear depth's level `level` as its first, as Godot's texture slice from that
 * mip (`ss_effects.cpp:1212`). WebGL has no texture view, so the texture's base level moves instead.
 *
 * @perFrame
 */
export function readDepthFromLevel(
  gl: THREE.WebGLRenderer,
  buffers: ScreenSpaceDepthBuffers,
  level: number,
  read: () => void
): void {
  const offset = level - buffers.downsample.baseLevel;
  if (offset === 0) return read();
  setBaseLevel(gl, buffers.linearDepth.texture, offset);
  read();
  setBaseLevel(gl, buffers.linearDepth.texture, 0);
}

/** @perFrame */
function setBaseLevel(gl: THREE.WebGLRenderer, texture: THREE.Texture, level: number): void {
  const context = gl.getContext() as WebGL2RenderingContext;
  const storage = (gl.properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture;
  gl.state.bindTexture(context.TEXTURE_2D_ARRAY, storage, context.TEXTURE0);
  context.texParameteri(context.TEXTURE_2D_ARRAY, context.TEXTURE_BASE_LEVEL, level);
}
