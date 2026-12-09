/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  ssaoBlurModes,
  ssaoInterleaveMode,
  type SsaoBlurMode,
  type SsaoInterleaveMode,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import {
  ssilGatherParameters,
  type SsilEnvironment,
  type SsilProjectSettings,
} from '../../../godot/rendering/environment/screenSpaceIndirectLighting.js';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { computeLoadedName } from '../../template/compute/loadedImages.js';
import { sumImageName } from '../../template/compute/sumPasses.js';
import type { StoredImage, TiledDispatch } from '../../template/compute/tiledDispatch.js';
import type { AdaptiveBuffers } from '../deinterleavedBuffers.js';
import { arrayLayer, GATHER_ROTATION_MATRICES, paramsValues, sliceValues } from '../deinterleavedGather.js';
import { groupsOf, imageOf } from '../dispatchShapes.js';
import { effectDispatch } from '../effectDispatch.js';
import { readDepthFromLevel } from '../screenSpaceDepth/downsampleDepth.js';
import type { ScreenSpaceDepthBuffers } from '../screenSpaceDepth/screenSpaceDepthBuffers.js';
import type { IndirectLightBuffers } from './indirectLightBuffers.js';

/** The frame one indirect light reads, as WebGL drew it, and the camera and settings it reads it with. */
export interface IndirectLightInputs {
  /** The frame's linear depth, which the caller has downsampled. */
  readonly depth: ScreenSpaceDepthBuffers;
  /** Godot's normal and roughness, each normal component as `n * 0.5 + 0.5`. */
  readonly normalRoughness: THREE.Texture;
  /** The last frame's level 5, which a read at level 5 of the whole chain reads alone (`ssil.glsl:211`). */
  readonly lastFrame: THREE.Texture;
  /** The camera's projection, as Godot's `p_projection`. */
  readonly projection: THREE.Matrix4;
  /** From this frame's screen to the last frame's (`render_forward_clustered.cpp:1448`). */
  readonly reprojection: THREE.Matrix4;
  readonly ssil: SsilEnvironment;
  readonly project: SsilProjectSettings;
}

const GATHER = effectDispatch('effects/ssil.glsl', '\n', ['source_normal']);
const GATHER_BASE = effectDispatch('effects/ssil.glsl', '\n#define SSIL_BASE\n', ['source_normal']);
/** The adaptive gather reads `counter.sum` from the total of the importance's adds. */
const GATHER_ADAPTIVE = effectDispatch(
  'effects/ssil.glsl',
  '\n#define ADAPTIVE\n',
  ['source_normal'],
  new Set(['counter'])
);

const COUNTER_SUM = sumImageName({ buffer: 'counter', member: 'sum' });
const BASE_WEIGHTS = computeLoadedName('edges_weights_image');

const importanceFor = (mode: string) =>
  effectDispatch('effects/ssil_importance_map.glsl', `\n#define ${mode}\n`);
const GENERATE_IMPORTANCE = importanceFor('GENERATE_MAP');
const PROCESS_IMPORTANCE_A = importanceFor('PROCESS_MAPA');
const PROCESS_IMPORTANCE_B = importanceFor('PROCESS_MAPB');

const BLURS: Record<SsaoBlurMode, ReturnType<typeof effectDispatch>> = {
  nonSmart: effectDispatch('effects/ssil_blur.glsl', '\n#define MODE_NON_SMART\n'),
  smart: effectDispatch('effects/ssil_blur.glsl', '\n#define MODE_SMART\n'),
  wide: effectDispatch('effects/ssil_blur.glsl', '\n#define MODE_WIDE\n'),
};

const INTERLEAVES: Record<SsaoInterleaveMode, ReturnType<typeof effectDispatch>> = {
  nonSmart: effectDispatch('effects/ssil_interleave.glsl', '\n#define MODE_NON_SMART\n'),
  smart: effectDispatch('effects/ssil_interleave.glsl', '\n#define MODE_SMART\n'),
  half: effectDispatch('effects/ssil_interleave.glsl', '\n#define MODE_HALF\n'),
};

/** `screen_space_indirect_lighting` into `buffers.light` (`ss_effects.cpp:724`). */
export function generateIndirectLight(
  gl: THREE.WebGLRenderer,
  buffers: IndirectLightBuffers,
  inputs: IndirectLightInputs
): void {
  readDepthFromLevel(gl, inputs.depth, inputs.depth.downsample.ssilLevel, () =>
    gatherSamples(gl, buffers, inputs)
  );
  blur(gl, buffers, inputs);
  interleave(gl, buffers, inputs);
}

/** Each slice's gather, adaptive at Ultra after a base gather and its importance (`ss_effects.cpp:765-931`). */
function gatherSamples(
  gl: THREE.WebGLRenderer,
  buffers: IndirectLightBuffers,
  inputs: IndirectLightInputs
): void {
  const shared = gatherValues(buffers, inputs);
  const isUnblurred = ssaoBlurModes(inputs.project.quality, inputs.project.blurPasses).length === 0;
  const lightOf = (slice: number) =>
    isUnblurred ? arrayLayer(buffers.sliceArray, slice) : imageOf(buffers.deinterleaved[slice]!);
  const { adaptive, baseWeights } = buffers;
  if (!adaptive || !baseWeights) return gatherSlices(gl, GATHER(gl), buffers, shared, lightOf, buffers.edges);
  gatherSlices(
    gl,
    GATHER_BASE(gl),
    buffers,
    shared,
    (slice) => arrayLayer(adaptive.base, slice),
    baseWeights
  );
  const adaptiveValues = {
    ...shared,
    source_ssil: adaptive.base.texture,
    source_importance: adaptive.importance.texture,
    [COUNTER_SUM]: buildImportance(gl, buffers, adaptive, inputs),
  };
  gatherSlices(gl, GATHER_ADAPTIVE(gl), buffers, adaptiveValues, lightOf, buffers.edges, baseWeights);
}

/** `SSILGatherPushConstant` and the inputs every slice's gather reads (`ss_effects.cpp:743-860`). */
function gatherValues(buffers: IndirectLightBuffers, inputs: IndirectLightInputs): Record<string, unknown> {
  const { width, height } = buffers.shape;
  const parameters = ssilGatherParameters(
    inputs.ssil,
    inputs.project,
    { width, height },
    inputs.projection.elements
  );
  return {
    source_depth_mipmaps: inputs.depth.linearDepth.texture,
    source_normal: inputs.normalRoughness,
    last_frame: inputs.lastFrame,
    'projection_constants.reprojection': inputs.reprojection,
    'constants.rotation_matrices': GATHER_ROTATION_MATRICES,
    ...paramsValues(parameters),
  };
}

/**
 * `gather_ssil`, each slice the quality gathers into `lightOf(slice)` and `edges`
 * (`ss_effects.cpp:639-682`). The adaptive gather loads `baseWeights` as it writes `edges`.
 */
function gatherSlices(
  gl: THREE.WebGLRenderer,
  dispatch: TiledDispatch,
  buffers: IndirectLightBuffers,
  shared: Record<string, unknown>,
  lightOf: (slice: number) => StoredImage,
  edges: readonly THREE.WebGLRenderTarget[],
  baseWeights?: readonly THREE.WebGLRenderTarget[]
): void {
  for (const slice of buffers.slices) {
    const values = { ...shared, ...sliceValues(slice, buffers.shape) };
    if (baseWeights) values[BASE_WEIGHTS] = baseWeights[slice]!.texture;
    const stored = new Map([
      ['dest_image', lightOf(slice)],
      ['edges_weights_image', imageOf(edges[slice]!)],
    ]);
    dispatch.run(gl, groupsOf(buffers.sliceSize), values, stored);
  }
}

/** Ultra's importance map, and the texel that totals its `counter.sum` (`ss_effects.cpp:868-926`). */
function buildImportance(
  gl: THREE.WebGLRenderer,
  buffers: IndirectLightBuffers,
  adaptive: AdaptiveBuffers,
  { ssil }: IndirectLightInputs
): THREE.Texture {
  const { width, height } = buffers.sliceSize;
  const shared = {
    'params.half_screen_pixel_size': new THREE.Vector2(1 / width, 1 / height),
    'params.intensity': ssil.intensity * Math.PI,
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

/** The edge-aware blur, from the slices to the pong and back (`ss_effects.cpp:935-996`). */
function blur(
  gl: THREE.WebGLRenderer,
  buffers: IndirectLightBuffers,
  { ssil, project }: IndirectLightInputs
): void {
  const { width, height } = buffers.sliceSize;
  const shared = {
    'params.edge_sharpness': 1 - ssil.sharpness,
    'params.half_screen_pixel_size': new THREE.Vector2(1 / width, 1 / height),
  };
  const modes = ssaoBlurModes(project.quality, project.blurPasses);
  modes.forEach((mode, pass) => {
    const [source, target] =
      pass % 2 === 0 ? [buffers.deinterleaved, buffers.pong] : [buffers.pong, buffers.deinterleaved];
    const dispatch = BLURS[mode](gl);
    for (const slice of buffers.slices) {
      const values = {
        ...shared,
        source_ssil: source[slice]!.texture,
        source_edges: buffers.edges[slice]!.texture,
      };
      const stored =
        pass === modes.length - 1 ? arrayLayer(buffers.sliceArray, slice) : imageOf(target[slice]!);
      dispatch.run(gl, groupsOf(buffers.sliceSize), values, stored);
    }
  });
}

/** Back to the world buffer's size from the slices the blur wrote last (`ss_effects.cpp:998-1036`). */
function interleave(
  gl: THREE.WebGLRenderer,
  buffers: IndirectLightBuffers,
  { ssil, project }: IndirectLightInputs
): void {
  const mode = ssaoInterleaveMode(project.quality);
  if (mode === 'smart') copyEdges(gl, buffers);
  const { width, height } = buffers.shape;
  const values = {
    source_texture: buffers.sliceArray.texture,
    source_edges: buffers.edgesArray.texture,
    'params.inv_sharpness': 1 - ssil.sharpness,
    'params.size_modifier': project.isHalfSize ? 4 : 2,
    'params.pixel_size': new THREE.Vector2(1 / width, 1 / height),
  };
  INTERLEAVES[mode](gl).run(gl, groupsOf(buffers.shape), values, imageOf(buffers.light));
}

/** The edges as the one array the smart interleave reads, which no gather can store into as the blur reads them. */
function copyEdges(gl: THREE.WebGLRenderer, buffers: IndirectLightBuffers): void {
  for (const slice of buffers.slices)
    copyTexels(gl, buffers.edges[slice]!.texture, buffers.edgesArray, { layer: slice });
}
