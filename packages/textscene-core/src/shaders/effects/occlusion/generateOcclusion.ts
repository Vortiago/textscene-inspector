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
  ssaoDepthLinearize,
  ssaoGatherParameters,
  ssaoInterleaveMode,
  type BufferSize,
  type SsaoBlurMode,
  type SsaoDownsampleMode,
  type SsaoEnvironment,
  type SsaoInterleaveMode,
  type SsaoProjectSettings,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { sumImageName } from '../../template/compute/sumPasses.js';
import type { StoredImage, TiledDispatch } from '../../template/compute/tiledDispatch.js';
import { effectDispatch } from '../effectDispatch.js';
import type { AdaptiveBuffers, OcclusionBuffers } from './occlusionBuffers.js';

/** The frame one occlusion reads, as WebGL drew it, and the camera and settings it reads it with. */
export interface OcclusionInputs {
  readonly depth: THREE.Texture;
  /** Godot's normal and roughness, each normal component as `n * 0.5 + 0.5`. */
  readonly normalRoughness: THREE.Texture;
  /** The camera's projection, as Godot's `p_projection`. */
  readonly projection: THREE.Matrix4;
  readonly ssao: SsaoEnvironment;
  readonly project: SsaoProjectSettings;
}

/** `ss_effects.cpp:57-63`, by the downsample's mode and whether it reads every fourth texel. */
const DOWNSAMPLE_DEFINES: Record<SsaoDownsampleMode, string> = {
  plain: '\n',
  halfBuffers: '\n#define USE_HALF_BUFFERS\n',
  mips: '\n#define GENERATE_MIPS\n',
  fullMips: '\n#define GENERATE_MIPS\n#define GENERATE_FULL_MIPS',
};

const downsampleFor = (defines: string) =>
  effectDispatch('effects/ss_effects_downsample.glsl', defines, ['source_depth']);

const DOWNSAMPLES = Object.fromEntries(
  Object.entries(DOWNSAMPLE_DEFINES).map(([mode, defines]) => [
    mode,
    { fullSize: downsampleFor(defines), halfSize: downsampleFor(`${defines}#define USE_HALF_SIZE\n`) },
  ])
) as Record<
  SsaoDownsampleMode,
  { fullSize: ReturnType<typeof downsampleFor>; halfSize: ReturnType<typeof downsampleFor> }
>;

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

/** `compute_list_dispatch_threads` rounds each axis up to whole groups of 8. */
const groupsOf = ({ width, height }: BufferSize): [number, number, number] => [
  Math.ceil(width / 8),
  Math.ceil(height / 8),
  1,
];

/** A push constant as its uniform reads it: a pair as a vector. */
const uniformOf = (value: unknown) =>
  Array.isArray(value) ? new THREE.Vector2(...(value as [number, number])) : value;

const imageOf = (target: THREE.WebGLRenderTarget): StoredImage => ({
  target,
  size: [target.width, target.height],
});

/** `downsample_depth`, then `generate_ssao`, into `buffers.occlusion` (`ss_effects.cpp:502`, `:1130`). */
export function generateOcclusion(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  inputs: OcclusionInputs
): void {
  downsampleDepth(gl, buffers, inputs);
  gatherSamples(gl, buffers, inputs);
  blur(gl, buffers, inputs);
  interleave(gl, buffers, inputs);
}

/** Godot's depth is one minus three's: `mul / (add - (1 - d))` is `-mul / ((1 - add) - d)`. */
function threeDepthLinearize(projection: THREE.Matrix4) {
  const { z_near, z_far, isOrthogonal } = ssaoDepthLinearize(projection.elements);
  if (isOrthogonal) return { 'params.z_near': z_far, 'params.z_far': z_near, 'params.orthogonal': true };
  return { 'params.z_near': -z_near, 'params.z_far': 1 - z_far, 'params.orthogonal': false };
}

function downsampleDepth(gl: THREE.WebGLRenderer, buffers: OcclusionBuffers, inputs: OcclusionInputs): void {
  const { mode, isHalfSize } = buffers.downsample;
  if (mode === 'fullMips') throw new Error('expected a gather from the base level, got full mips');
  const dispatch = DOWNSAMPLES[mode][isHalfSize ? 'halfSize' : 'fullSize'](gl);
  const { width, height } = buffers.shape;
  const values = {
    source_depth: inputs.depth,
    ...threeDepthLinearize(inputs.projection),
    'params.pixel_size': new THREE.Vector2(1 / width, 1 / height),
    'params.radius_sq': 1,
  };
  const { width: levelWidth, height: levelHeight } = buffers.linearDepth;
  dispatch.run(gl, groupsOf({ width: levelWidth, height: levelHeight }), values, depthLevels(buffers));
}

/** `dest_image0` and each mip's `dest_image<n>`, a level of the linear depth (`ss_effects.cpp:558-566`). */
function depthLevels({ linearDepth, downsample }: OcclusionBuffers): Map<string, StoredImage> {
  const levels = Array.from({ length: 1 + downsample.mipLevels }, (_, mip): [string, StoredImage] => {
    const size = [Math.max(1, linearDepth.width >> mip), Math.max(1, linearDepth.height >> mip)] as const;
    return [`dest_image${mip}`, { target: linearDepth, size, mip }];
  });
  return new Map(levels);
}

/** The gather of each slice, adaptive at Ultra after a base gather and its importance (`ss_effects.cpp:1150-1314`). */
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
    source_depth_mipmaps: buffers.linearDepth.texture,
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

/**
 * Ultra's importance map from the base gather, and the texture whose texel (0, 0) totals its adds into
 * `counter.sum`, which Godot resets after each frame (`ss_effects.cpp:1255-1311`, `:1423`).
 */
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
