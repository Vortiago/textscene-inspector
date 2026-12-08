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
  ssaoReadsBlurredFromPong,
  type BufferSize,
  type SsaoBlurMode,
  type SsaoDownsampleMode,
  type SsaoEnvironment,
  type SsaoInterleaveMode,
  type SsaoProjectSettings,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type { StoredImage } from '../../template/compute/tiledDispatch.js';
import { effectDispatch } from '../effectDispatch.js';
import type { OcclusionBuffers } from './occlusionBuffers.js';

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

const gatherFor = (defines: string) => effectDispatch('effects/ssao.glsl', defines, ['source_normal']);
const GATHER = gatherFor('\n');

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

/** `gather_ssao` for each slice the quality gathers (`ss_effects.cpp:1056-1094`). */
function gatherSamples(gl: THREE.WebGLRenderer, buffers: OcclusionBuffers, inputs: OcclusionInputs): void {
  if (buffers.importance) throw new Error('expected a quality below Ultra, whose gather is not adaptive');
  const { width, height } = buffers.shape;
  const parameters = ssaoGatherParameters(
    inputs.ssao,
    inputs.project,
    { width, height },
    inputs.projection.elements
  );
  const shared: Record<string, unknown> = {
    source_depth_mipmaps: buffers.linearDepth.texture,
    source_normal: inputs.normalRoughness,
    'constants.rotation_matrices': ROTATION_MATRICES,
    ...Object.fromEntries(
      Object.entries(parameters).map(([name, value]) => [`params.${name}`, uniformOf(value)])
    ),
  };
  const dispatch = GATHER(gl);
  for (const slice of buffers.slices) {
    const offset = [slice % 2, Math.trunc(slice / 2)] as const;
    const values = {
      ...shared,
      'params.pass': slice,
      'params.pass_coord_offset': new THREE.Vector2(...offset),
      'params.pass_uv_offset': new THREE.Vector2(offset[0] / width, offset[1] / height),
    };
    dispatch.run(gl, groupsOf(buffers.sliceSize), values, imageOf(buffers.deinterleaved[slice]!));
  }
}

/** The edge-aware blur, from the slices to the pong and back (`ss_effects.cpp:1316-1381`). */
function blur(gl: THREE.WebGLRenderer, buffers: OcclusionBuffers, { ssao, project }: OcclusionInputs): void {
  const { width, height } = buffers.sliceSize;
  const shared = {
    'params.edge_sharpness': 1 - ssao.sharpness,
    'params.half_screen_pixel_size': new THREE.Vector2(1 / width, 1 / height),
  };
  ssaoBlurModes(project.quality, project.blurPasses).forEach((mode, pass) => {
    const [source, target] =
      pass % 2 === 0 ? [buffers.deinterleaved, buffers.pong] : [buffers.pong, buffers.deinterleaved];
    const dispatch = BLURS[mode](gl);
    for (const slice of buffers.slices) {
      const values = { ...shared, source_ssao: source[slice]!.texture };
      dispatch.run(gl, groupsOf(buffers.sliceSize), values, imageOf(target[slice]!));
    }
  });
}

/** Back to the world buffer's size from the slices the blur wrote last (`ss_effects.cpp:1384-1420`). */
function interleave(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  { ssao, project }: OcclusionInputs
): void {
  const blurred = ssaoReadsBlurredFromPong(project.quality, project.blurPasses)
    ? buffers.pong
    : buffers.deinterleaved;
  copySlices(gl, buffers, blurred);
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

/** Copies the gathered slices of `from` into the slice array, the one texture Godot's array view reads. */
function copySlices(
  gl: THREE.WebGLRenderer,
  buffers: OcclusionBuffers,
  from: readonly THREE.WebGLRenderTarget[]
): void {
  // A copy into a target no draw has bound yet finds no storage of its size.
  gl.initRenderTarget(buffers.sliceArray);
  for (const slice of buffers.slices)
    gl.copyTextureToTexture(
      from[slice]!.texture,
      buffers.sliceArray.texture,
      null,
      new THREE.Vector3(0, 0, slice)
    );
}
