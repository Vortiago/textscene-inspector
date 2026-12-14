/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { effectDispatch } from '../effectDispatch.js';
import { groupsOf, imageOf } from '../dispatchShapes.js';
import { drawGodotDepth } from '../godotDepth.js';
import type { ReflectionBuffers } from './reflectionBuffers.js';
import { drawSeparableFilter } from './separableFilter.js';
import { effectStageReader } from '../effectStages.js';

/** The frame one reflection reads, as WebGL drew it, and the camera and settings it traces with. */
export interface ReflectionInputs {
  readonly depth: THREE.Texture;
  /** Godot's normal and roughness, each normal component as `n * 0.5 + 0.5`. */
  readonly normalRoughness: THREE.Texture;
  /** The last frame's level at the trace's size (`ss_effects.cpp:1635-1639`). */
  readonly lastFrame: THREE.Texture;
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
  effectDispatch('effects/screen_space_reflection_downsample.glsl', defines)
);
const HIZ = ODD_DEFINES.map((defines) => effectDispatch('effects/screen_space_reflection_hiz.glsl', defines));
const TRACE = effectDispatch('effects/screen_space_reflection.glsl', '\n');
const RESOLVE = effectDispatch('effects/screen_space_reflection_resolve.glsl', '\n');

const sizeOf = ({ width, height }: THREE.WebGLRenderTarget) => new THREE.Vector2(width, height);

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
  noteStages(gl, buffers);
}

/**
 * Each target the passes wrote, for a debug read of the chain.
 * @perFrame
 */
function noteStages(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers): void {
  const noteEffectStage = effectStageReader();
  if (!noteEffectStage) return;
  if (buffers.frameDepth) noteEffectStage(gl, 'frame depth', buffers.frameDepth);
  if (buffers.normalRoughness) noteEffectStage(gl, 'half normal roughness', buffers.normalRoughness);
  for (let mip = 0; mip < buffers.hizLevels.length; mip++)
    noteEffectStage(gl, 'hiz', buffers.hizLevels[mip]!);
  noteEffectStage(gl, 'trace', buffers.colorLevels[0]!);
  noteEffectStage(gl, 'mip level', buffers.mipLevel);
  if (buffers.final) noteEffectStage(gl, 'resolve', buffers.final);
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
    source_last_frame: inputs.lastFrame,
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
  const dispatch = TRACE(gl);
  dispatch.run(gl, groupsOf(base), values, images);
}

/** Each level of the reflection blurred from the one before (`:1666-1690`), then the chain as one texture. */
function filterByRoughness(gl: THREE.WebGLRenderer, buffers: ReflectionBuffers): void {
  const levels = buffers.colorLevels;
  for (let mip = 1; mip < levels.length; mip++) {
    const [source, dest] = [levels[mip - 1]!.texture, levels[mip]!];
    drawSeparableFilter(gl, { source, across: buffers.filterAcross[mip - 1]!, dest, mip });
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

/** Copies each level target into its level of `chain`, the one texture a read reaches every level of. */
function copyLevels(
  gl: THREE.WebGLRenderer,
  levels: readonly THREE.WebGLRenderTarget[],
  chain: THREE.WebGLRenderTarget
): void {
  levels.forEach((level, mip) => copyTexels(gl, level.texture, chain, { level: mip }));
}
