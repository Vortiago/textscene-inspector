/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import type { StoredImage } from '../../template/compute/tiledDispatch.js';
import { effectDispatch } from '../effectDispatch.js';
import { drawGodotDepth } from '../godotDepth.js';
import type { ReflectionBuffers } from './reflectionBuffers.js';

/** The frame one reflection reads, as WebGL drew it, and the camera and settings it traces with. */
export interface ReflectionInputs {
  readonly depth: THREE.Texture;
  /** Godot's normal and roughness, each normal component as `n * 0.5 + 0.5`. */
  readonly normalRoughness: THREE.Texture;
  /** Godot's projection of the camera, its depth corrected (`ss_effects.cpp:1489-1494`). */
  readonly projection: THREE.Matrix4;
  readonly inverseProjection: THREE.Matrix4;
  /** From this frame's screen to the last frame's (`render_forward_clustered.cpp:1469-1476`). */
  readonly reprojection: THREE.Matrix4;
  readonly isOrthogonal: boolean;
  readonly maxSteps: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
  readonly depthTolerance: number;
}

/** `ss_effects.cpp:286-289` and `:301-304`, by whether the level read has an odd width and height. */
const ODD_DEFINES = [
  '\n',
  '\n#define MODE_ODD_WIDTH\n',
  '\n#define MODE_ODD_HEIGHT\n',
  '\n#define MODE_ODD_WIDTH\n#define MODE_ODD_HEIGHT\n',
] as const;

const DOWNSAMPLES = ODD_DEFINES.map((defines) =>
  effectDispatch('effects/screen_space_reflection_downsample.glsl', defines, ['source_normal_roughness'])
);
const HIZ = ODD_DEFINES.map((defines) => effectDispatch('effects/screen_space_reflection_hiz.glsl', defines));
const TRACES = {
  drawnNormals: effectDispatch('effects/screen_space_reflection.glsl', '\n', ['source_normal_roughness']),
  storedNormals: effectDispatch('effects/screen_space_reflection.glsl', '\n'),
};
const FILTER = effectDispatch('effects/screen_space_reflection_filter.glsl', '\n');
const RESOLVE = effectDispatch('effects/screen_space_reflection_resolve.glsl', '\n', [
  'source_normal_roughness',
]);
const LAST_FRAME_COPIES = {
  whole: effectDispatch('effects/copy.glsl', '\n#define MODE_SIMPLE_COPY\n', ['source_color']),
  halved: effectDispatch('effects/copy.glsl', '\n#define MODE_MIPMAP\n', ['source_color']),
};

/** `COPY_FLAG_SANITIZE_INF_NAN` (`copy.glsl:20`). */
const FLAG_SANITIZE_INF_NAN = 1 << 9;

/** `compute_list_dispatch_threads` rounds each axis up to whole groups of 8. */
const groupsOf = ({ width, height }: { width: number; height: number }): [number, number, number] => [
  Math.ceil(width / 8),
  Math.ceil(height / 8),
  1,
];

const sizeOf = ({ width, height }: THREE.WebGLRenderTarget) => new THREE.Vector2(width, height);

const imageOf = (target: THREE.WebGLRenderTarget): StoredImage => ({
  target,
  size: [target.width, target.height],
});

/** The mode a level of `width` by `height` is read with. */
const oddModeOf = ({ width, height }: { width: number; height: number }) => (width % 2) + 2 * (height % 2);

/** `SSEffects::screen_space_reflection`, into `buffers.final` at half size or `buffers.color` (`:1471`). */
export function generateReflection(
  gl: THREE.WebGLRenderer,
  buffers: ReflectionBuffers,
  inputs: ReflectionInputs
): void {
  drawDepthBase(gl, buffers, inputs);
  drawHiz(gl, buffers);
  trace(gl, buffers, inputs);
  filterByRoughness(gl, buffers);
  if (buffers.shape.isHalfSize) resolve(gl, buffers, inputs);
}

/** The base of the depth pyramid: the frame's depth, or its downsample with the normals (`:1515-1559`). */
function drawDepthBase(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers, inputs: ReflectionInputs): void {
  const base = buffers.hizLevels[0]!;
  if (!buffers.frameDepth) {
    drawGodotDepth(gl, inputs.depth, base);
    return;
  }
  drawGodotDepth(gl, inputs.depth, buffers.frameDepth);
  const values = {
    source_depth: buffers.frameDepth.texture,
    source_normal_roughness: inputs.normalRoughness,
    'params.screen_size': sizeOf(base),
  };
  const images = new Map([
    ['dest_depth', imageOf(base)],
    ['dest_normal_roughness', imageOf(buffers.normalRoughness!)],
  ]);
  DOWNSAMPLES[oddModeOf(buffers.frameDepth)]!(gl).run(gl, groupsOf(base), values, images);
}

/** Each level of the depth pyramid from the one before (`:1563-1610`), then the pyramid as one texture. */
function drawHiz(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers): void {
  const levels = buffers.hizLevels;
  for (let mip = 1; mip < levels.length; mip++) {
    // At full size Godot reads level 1 from the frame's depth (`:1573`): level 0 holds the same texels.
    const [source, dest] = [levels[mip - 1]!, levels[mip]!];
    const values = { source: source.texture, 'params.screen_size': sizeOf(dest) };
    HIZ[oddModeOf(source)]!(gl).run(gl, groupsOf(dest), values, imageOf(dest));
  }
  copyLevels(gl, levels, buffers.hiz);
}

function trace(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers, inputs: ReflectionInputs): void {
  const base = buffers.colorLevels[0]!;
  const values = {
    source_last_frame: buffers.lastFrame.texture,
    source_hiz: buffers.hiz.texture,
    source_normal_roughness: buffers.normalRoughness?.texture ?? inputs.normalRoughness,
    'scene_data.projection': [inputs.projection, inputs.projection],
    'scene_data.inv_projection': [inputs.inverseProjection, inputs.inverseProjection],
    'scene_data.reprojection': [inputs.reprojection, inputs.reprojection],
    'scene_data.eye_offset': [new THREE.Vector4(), new THREE.Vector4()],
    'params.screen_size': sizeOf(base),
    'params.mipmaps': buffers.mipCount,
    'params.num_steps': inputs.maxSteps,
    'params.distance_fade': inputs.fadeOut,
    'params.curve_fade_in': inputs.fadeIn,
    'params.depth_tolerance': inputs.depthTolerance,
    'params.orthogonal': inputs.isOrthogonal,
    'params.view_index': 0,
  };
  const images = new Map([
    ['output_color', imageOf(base)],
    ['output_mip_level', imageOf(buffers.mipLevel)],
  ]);
  const dispatch = TRACES[buffers.normalRoughness ? 'storedNormals' : 'drawnNormals'](gl);
  dispatch.run(gl, groupsOf(base), values, images);
}

/** Each level of the reflection blurred from the one before (`:1666-1690`), then the chain as one texture. */
function filterByRoughness(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers): void {
  const levels = buffers.colorLevels;
  for (let mip = 1; mip < levels.length; mip++) {
    const [source, dest] = [levels[mip - 1]!, levels[mip]!];
    const values = { source: source.texture, 'params.screen_size': sizeOf(dest), 'params.mip_level': mip };
    FILTER(gl).run(gl, groupsOf(dest), values, imageOf(dest));
  }
  copyLevels(gl, levels, buffers.color);
}

/** The half-size reflection at the frame's size, by the nearest half-size depth and normal (`:1694-1730`). */
function resolve(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers, inputs: ReflectionInputs): void {
  const final = buffers.final!;
  const values = {
    source_depth: buffers.frameDepth!.texture,
    source_normal_roughness: inputs.normalRoughness,
    source_depth_half: buffers.hizLevels[0]!.texture,
    source_normal_roughness_half: buffers.normalRoughness!.texture,
    source_color: buffers.color.texture,
    source_mip_level: buffers.mipLevel.texture,
    'params.screen_size': sizeOf(final),
  };
  RESOLVE(gl).run(gl, groupsOf(final), values, imageOf(final));
}

/** `copy_internal_texture_to_last_frame`: the finished `frame` for the next trace (`ss_effects.cpp:396-419`). */
export function copyLastFrame(
  gl: THREE.WebGLRenderer,
  buffers: ReflectionBuffers,
  frame: THREE.Texture
): void {
  const dest = buffers.lastFrame;
  const { width, height } = frame.image as { width: number; height: number };
  const isWhole = width === dest.width && height === dest.height;
  const values = {
    source_color: frame,
    'params.section': new THREE.Vector4(0, 0, dest.width, dest.height),
    'params.target': new THREE.Vector2(0, 0),
    'params.flags': isWhole ? FLAG_SANITIZE_INF_NAN : 0,
  };
  LAST_FRAME_COPIES[isWhole ? 'whole' : 'halved'](gl).run(gl, groupsOf(dest), values, imageOf(dest));
}

/** Copies each level target into its level of `chain`, the one texture a read reaches every level of. */
function copyLevels(
  gl: THREE.WebGLRenderer,
  levels: readonly THREE.WebGLRenderTarget[],
  chain: THREE.WebGLRenderTarget
): void {
  levels.forEach((level, mip) => gl.copyTextureToTexture(level.texture, chain.texture, null, null, 0, mip));
}
