/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  SSAO_ROTATION_MATRICES,
  ssaoBlurModes,
  ssaoGatherParameters,
  ssaoInterleaveMode,
  type SsaoBlurMode,
  type SsaoEnvironment,
  type SsaoInterleaveMode,
  type SsaoProjectSettings,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { sumImageName } from '../../template/compute/sumPasses.js';
import type { StoredImage, TiledDispatch } from '../../template/compute/tiledDispatch.js';
import { effectDispatch } from '../effectDispatch.js';
import { groupsOf, imageOf } from '../dispatchShapes.js';
import { readDepthFromLevel } from '../screenSpaceDepth/downsampleDepth.js';
import type { ScreenSpaceDepthBuffers } from '../screenSpaceDepth/screenSpaceDepthBuffers.js';
import type { AdaptiveBuffers, OcclusionBuffers } from './occlusionBuffers.js';

/** The frame one occlusion reads, as WebGL drew it, and the camera and settings it reads it with. */
export interface OcclusionInputs {
  /** The frame's linear depth, which the caller has downsampled. */
  readonly depth: ScreenSpaceDepthBuffers;
  /** Godot's normal and roughness, each normal component as `n * 0.5 + 0.5`. */
  readonly normalRoughness: THREE.Texture;
  /** The camera's projection, as Godot's `p_projection`. */
  readonly projection: THREE.Matrix4;
  readonly ssao: SsaoEnvironment;
  readonly project: SsaoProjectSettings;
}

const GATHER = effectDispatch('effects/ssao.glsl', '\n', ['source_normal']);
const GATHER_BASE = effectDispatch('effects/ssao.glsl', '\n#define SSAO_BASE\n', ['source_normal']);
/** The adaptive gather reads `counter.sum` from the total of the importance's adds. */
const GATHER_ADAPTIVE = effectDispatch(
  'effects/ssao.glsl',
  '\n#define ADAPTIVE\n',
  ['source_normal'],
  new Set(['counter'])
);

const COUNTER_SUM = sumImageName({ buffer: 'counter', member: 'sum' });

const importanceFor = (mode: string) =>
  effectDispatch('effects/ssao_importance_map.glsl', `\n#define ${mode}\n`);
const GENERATE_IMPORTANCE = importanceFor('GENERATE_MAP');
const PROCESS_IMPORTANCE_A = importanceFor('PROCESS_MAPA');
const PROCESS_IMPORTANCE_B = importanceFor('PROCESS_MAPB');

const BLURS: Record<SsaoBlurMode, ReturnType<typeof effectDispatch>> = {
  nonSmart: effectDispatch('effects/ssao_blur.glsl', '\n#define MODE_NON_SMART\n'),
  smart: effectDispatch('effects/ssao_blur.glsl', '\n#define MODE_SMART\n'),
  wide: effectDispatch('effects/ssao_blur.glsl', '\n#define MODE_WIDE\n'),
};

const INTERLEAVES: Record<SsaoInterleaveMode, ReturnType<typeof effectDispatch>> = {
  nonSmart: effectDispatch('effects/ssao_interleave.glsl', '\n#define MODE_NON_SMART\n'),
  smart: effectDispatch('effects/ssao_interleave.glsl', '\n#define MODE_SMART\n'),
  half: effectDispatch('effects/ssao_interleave.glsl', '\n#define MODE_HALF\n'),
};

/** `SSEffectsGatherConstants`, four `vec4` per pass (`ss_effects.cpp:75-104`). */
const ROTATION_MATRICES = Array.from({ length: SSAO_ROTATION_MATRICES.length / 4 }, (_, index) =>
  new THREE.Vector4().fromArray(SSAO_ROTATION_MATRICES, index * 4)
);

/** A push constant as its uniform reads it: a pair as a vector. */
const uniformOf = (value: unknown) =>
  Array.isArray(value) ? new THREE.Vector2(...(value as [number, number])) : value;

/** `generate_ssao` into `buffers.occlusion` (`ss_effects.cpp:1130`). */
export function generateOcclusion(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  inputs: OcclusionInputs
): void {
  readDepthFromLevel(gl, inputs.depth, inputs.depth.downsample.ssaoLevel, () =>
    gatherSamples(gl, buffers, inputs)
  );
  blur(gl, buffers, inputs);
  interleave(gl, buffers, inputs);
}

/** Each slice's gather, adaptive at Ultra after a base gather and its importance (`ss_effects.cpp:1150`). */
function gatherSamples(gl: THREE.WebGLRenderer, buffers: OcclusionBuffers, inputs: OcclusionInputs): void {
  const shared = gatherValues(buffers, inputs);
  const isUnblurred = ssaoBlurModes(inputs.project.quality, inputs.project.blurPasses).length === 0;
  const storedOf = (slice: number) =>
    isUnblurred ? arrayLayer(buffers.sliceArray, buffers, slice) : imageOf(buffers.deinterleaved[slice]!);
  const { adaptive } = buffers;
  if (!adaptive) return gatherSlices(gl, GATHER(gl), buffers, shared, storedOf);
  gatherSlices(gl, GATHER_BASE(gl), buffers, shared, (slice) => arrayLayer(adaptive.base, buffers, slice));
  const counterTotal = buildImportance(gl, buffers, adaptive, inputs);
  const adaptiveValues = {
    ...shared,
    source_ssao: adaptive.base.texture,
    source_importance: adaptive.importance.texture,
    [COUNTER_SUM]: counterTotal,
  };
  gatherSlices(gl, GATHER_ADAPTIVE(gl), buffers, adaptiveValues, storedOf);
}

/** `SSAOGatherPushConstant` and the inputs every slice's gather reads (`ss_effects.cpp:1160-1208`). */
function gatherValues(buffers: OcclusionBuffers, inputs: OcclusionInputs): Record<string, unknown> {
  const { width, height } = buffers.shape;
  const parameters = ssaoGatherParameters(
    inputs.ssao,
    inputs.project,
    { width, height },
    inputs.projection.elements
  );
  return {
    source_depth_mipmaps: inputs.depth.linearDepth.texture,
    source_normal: inputs.normalRoughness,
    'constants.rotation_matrices': ROTATION_MATRICES,
    ...Object.fromEntries(
      Object.entries(parameters).map(([name, value]) => [`params.${name}`, uniformOf(value)])
    ),
  };
}

/** `gather_ssao`, each slice the quality gathers into `storedOf(slice)` (`ss_effects.cpp:1056-1094`). */
function gatherSlices(
  gl: THREE.WebGLRenderer,
  dispatch: TiledDispatch,
  buffers: OcclusionBuffers,
  shared: Record<string, unknown>,
  storedOf: (slice: number) => StoredImage
): void {
  const { width, height } = buffers.shape;
  for (const slice of buffers.slices) {
    const offset = [slice % 2, Math.trunc(slice / 2)] as const;
    const values = {
      ...shared,
      'params.pass': slice,
      'params.pass_coord_offset': new THREE.Vector2(...offset),
      'params.pass_uv_offset': new THREE.Vector2(offset[0] / width, offset[1] / height),
    };
    dispatch.run(gl, groupsOf(buffers.sliceSize), values, storedOf(slice));
  }
}

/** Ultra's importance map, and the texel that totals its `counter.sum` (`ss_effects.cpp:1255-1311`). */
function buildImportance(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  adaptive: AdaptiveBuffers,
  { ssao }: OcclusionInputs
): THREE.Texture {
  const { width, height } = buffers.sliceSize;
  const shared = {
    'params.half_screen_pixel_size': new THREE.Vector2(1 / width, 1 / height),
    'params.intensity': ssao.intensity,
    'params.power': ssao.power,
  };
  const { importance, importancePong, counterAdds, counterTotal } = adaptive;
  const groups = groupsOf({ width: importance.width, height: importance.height });
  GENERATE_IMPORTANCE(gl).run(
    gl,
    groups,
    { ...shared, source_texture: adaptive.base.texture },
    imageOf(importance)
  );
  PROCESS_IMPORTANCE_A(gl).run(
    gl,
    groups,
    { ...shared, source_importance: importance.texture },
    imageOf(importancePong)
  );
  const stored = new Map([
    ['dest_image', imageOf(importance)],
    [COUNTER_SUM, imageOf(counterAdds)],
  ]);
  PROCESS_IMPORTANCE_B(gl).run(gl, groups, { ...shared, source_importance: importancePong.texture }, stored);
  return counterTotal.sum(gl, counterAdds.texture);
}

/** The edge-aware blur, from the slices to the pong and back (`ss_effects.cpp:1316-1381`). */
function blur(gl: THREE.WebGLRenderer, buffers: OcclusionBuffers, { ssao, project }: OcclusionInputs): void {
  const { width, height } = buffers.sliceSize;
  const shared = {
    'params.edge_sharpness': 1 - ssao.sharpness,
    'params.half_screen_pixel_size': new THREE.Vector2(1 / width, 1 / height),
  };
  const modes = ssaoBlurModes(project.quality, project.blurPasses);
  modes.forEach((mode, pass) => {
    const [source, target] =
      pass % 2 === 0 ? [buffers.deinterleaved, buffers.pong] : [buffers.pong, buffers.deinterleaved];
    const dispatch = BLURS[mode](gl);
    for (const slice of buffers.slices) {
      const values = { ...shared, source_ssao: source[slice]!.texture };
      const stored =
        pass === modes.length - 1 ? arrayLayer(buffers.sliceArray, buffers, slice) : imageOf(target[slice]!);
      dispatch.run(gl, groupsOf(buffers.sliceSize), values, stored);
    }
  });
}

/** Back to the world buffer's size from the slices the blur wrote last (`ss_effects.cpp:1384-1420`). */
function interleave(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  { ssao, project }: OcclusionInputs
): void {
  const { width, height } = buffers.shape;
  const values = {
    source_texture: buffers.sliceArray.texture,
    'params.inv_sharpness': 1 - ssao.sharpness,
    'params.size_modifier': project.isHalfSize ? 4 : 2,
    'params.pixel_size': new THREE.Vector2(1 / width, 1 / height),
  };
  INTERLEAVES[ssaoInterleaveMode(project.quality)](gl).run(
    gl,
    groupsOf(buffers.shape),
    values,
    imageOf(buffers.occlusion)
  );
}

/** Layer `slice` of an array of slices, as the last pass to write a slice stores it for the interleave. */
function arrayLayer(
  array: THREE.WebGLArrayRenderTarget,
  { sliceSize }: OcclusionBuffers,
  slice: number
): StoredImage {
  return { target: array, size: [sliceSize.width, sliceSize.height], layer: slice };
}
