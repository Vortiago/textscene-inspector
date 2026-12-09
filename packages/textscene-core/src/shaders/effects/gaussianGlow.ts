/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  dot,
  float,
  int,
  ivec2,
  max,
  min,
  screenCoordinate,
  screenSize,
  select,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { shaderUvTexture } from '../uniforms/shaderUvTexture.js';
import { readAsStored, readRowsReversed } from '../language/readAsStored.js';
import { drawPassMesh } from '../template/compute/drawCompute.js';
import { passMesh } from '../template/compute/emitComputePass.js';
import { GLOW_FIREFLY_LUMA_WEIGHTS, GLOW_GAUSSIAN_KERNEL } from '../../godot/rendering/environment/glow.js';
import type { ChainSource } from './effectDispatch.js';

/** The bright pass of the first level, from the environment (`renderer_scene_render_rd.cpp:606`). */
export interface GlowFirstPass {
  readonly luminanceCap: number;
  readonly exposure: number;
  readonly bloom: number;
  readonly hdrBleedThreshold: number;
  readonly hdrBleedScale: number;
  /** The one-texel luminance of an auto exposure, and its scale, or nothing without one. */
  readonly autoExposure?: { readonly luminance: THREE.Texture; readonly scale: number };
}

/** One level of Godot's glow: `CopyEffects::gaussian_glow` (`copy_effects.cpp:812-853`). */
export interface GlowLevel {
  readonly source: ChainSource;
  readonly dest: THREE.WebGLRenderTarget;
  /** The horizontal blur of each row, as big as `dest`: 32-bit, as Godot's shared `temp_cache` is. */
  readonly rows: THREE.WebGLRenderTarget;
  readonly strength: number;
  /** The first level's bright pass, or nothing for a later level. */
  readonly firstPass?: GlowFirstPass;
}

type Int = ReturnType<typeof int>;
type Float = ReturnType<typeof float>;
type Vec4 = ReturnType<typeof vec4>;

/** WebGL's `gl_FragCoord`, which three flips into its screen coordinate (r187 `ScreenNode.js:160`). */
const fragCoord = vec2(screenCoordinate.x, screenSize.y.sub(screenCoordinate.y));

/**
 * `copy.glsl:98-105`: a cache pair shares one clamped centre, so past an edge reads alternate two texels.
 * @notPerFrame a pass is built once per renderer
 */
function glowEdge(texel: Int, size: Int): Int {
  const odd = texel.bitAnd(1);
  return max(min(texel.sub(odd) as never, max(size.sub(2) as never, 0 as never) as never), 0 as never).add(
    odd as never
  ) as unknown as Int;
}

/**
 * The uniforms both passes read: the level's size and the first level's luminance cap.
 * @notPerFrame a pass is built once per renderer
 */
function sectionUniforms() {
  return { width: uniform(1, 'int'), height: uniform(1, 'int'), luminanceCap: uniform(0) };
}

type Section = ReturnType<typeof sectionUniforms>;

/** `copy.glsl:110`: the firefly weights, which `max(cap, 6)` keeps from weighing a small cap too hard. */
const fireflyWeights = ({ luminanceCap }: Section) =>
  vec3(GLOW_FIREFLY_LUMA_WEIGHTS[0]!, GLOW_FIREFLY_LUMA_WEIGHTS[1]!, GLOW_FIREFLY_LUMA_WEIGHTS[2]!).div(
    max(luminanceCap, 6)
  );

/**
 * The nine taps of `copy.glsl`'s glow kernel, each at its offset, summed as Godot sums them.
 * @notPerFrame a pass is built once per renderer
 */
function blurred(tap: (offset: number) => Vec4): Vec4 {
  let sum = tap(0).mul(GLOW_GAUSSIAN_KERNEL[0]!);
  for (let step = 1; step < GLOW_GAUSSIAN_KERNEL.length; step++) {
    sum = sum
      .add(tap(step).mul(GLOW_GAUSSIAN_KERNEL[step]!))
      .add(tap(-step).mul(GLOW_GAUSSIAN_KERNEL[step]!));
  }
  return sum as unknown as Vec4;
}

/**
 * `copy.glsl:99-152`: each fragment's cache load and horizontal pass, one row of the level.
 * @notPerFrame a pass is built once per renderer
 */
function rowsPass(isFirst: boolean, isDrawn: boolean) {
  const section = sectionUniforms();
  const source = shaderUvTexture(new THREE.Texture());
  if (isDrawn) readRowsReversed(source);
  else readAsStored(source);
  const [x, y] = [int(fragCoord.x), int(fragCoord.y)];
  const size = vec2(float(section.width), float(section.height));
  const entry = (offset: number) => {
    const texel = vec2(
      float(glowEdge(x.add(offset) as unknown as Int, section.width as unknown as Int)),
      float(y)
    );
    const color = source
      .sample(texel.add(0.5).div(size) as never)
      .level(float(0) as never) as unknown as Vec4;
    return isFirst ? (color.div(dot(color.rgb, fireflyWeights(section)).add(1)) as unknown as Vec4) : color;
  };
  return { mesh: passMesh(blurred(entry) as unknown as Node), section, source };
}

/**
 * Vulkan saturates the step, so a NaN from equal edges is 0 where GLSL leaves it undefined.
 * @notPerFrame a pass is built once per renderer
 */
function saturatedSmoothstep(low: Float, high: Float, x: Float): Float {
  const ramp = x.sub(low).div(high.sub(low));
  const saturated = select(ramp.greaterThan(0), min(ramp, 1), float(0));
  return saturated.mul(saturated).mul(float(3).sub(saturated.mul(2))) as unknown as Float;
}

/**
 * `copy.glsl:163-198`: the vertical pass over the rows, then the glow's strength and bright pass.
 * @notPerFrame a pass is built once per renderer
 */
function levelPass(isFirst: boolean, usesAutoExposure: boolean) {
  const section = sectionUniforms();
  const rows = shaderUvTexture(new THREE.Texture());
  readAsStored(rows);
  const luminance = shaderUvTexture(new THREE.Texture());
  readAsStored(luminance);
  const values = {
    strength: uniform(1),
    exposure: uniform(1),
    bloom: uniform(0),
    hdrThreshold: uniform(1),
    hdrScale: uniform(1),
    autoExposureScale: uniform(1),
  };
  const [x, y] = [int(fragCoord.x), int(fragCoord.y)];
  const lastRow = section.height.sub(1) as unknown as Int;
  const rowAt = (offset: number) =>
    min(
      glowEdge(y.add(offset) as unknown as Int, section.height as unknown as Int) as never,
      lastRow as never
    );
  const row = (offset: number) =>
    rows.load(ivec2(x as never, rowAt(offset) as never) as never) as unknown as Vec4;
  let color = blurred(row);
  if (isFirst) color = color.div(float(1).sub(dot(color.rgb, fireflyWeights(section)))) as unknown as Vec4;
  color = color.mul(values.strength) as unknown as Vec4;
  if (isFirst) {
    if (usesAutoExposure)
      color = color.div(
        luminance.load(ivec2(0, 0) as never).r.div(values.autoExposureScale)
      ) as unknown as Vec4;
    color = color.mul(values.exposure) as unknown as Vec4;
    const peak = max(color.r, max(color.g, color.b)) as unknown as Float;
    const threshold = float(values.hdrThreshold);
    const knee = saturatedSmoothstep(threshold, threshold.add(values.hdrScale) as unknown as Float, peak);
    color = min(color.mul(max(knee, values.bloom)), vec4(section.luminanceCap)) as unknown as Vec4;
  }
  return { mesh: passMesh(color as unknown as Node), section, rows, luminance, values };
}

type RowsPass = ReturnType<typeof rowsPass>;
type LevelPass = ReturnType<typeof levelPass>;

/** Each renderer's passes, built at first use: a variant folds what Godot's flags choose, so none branches. */
const glowPassesFor = perObject(() => ({
  rows: new Map<string, RowsPass>(),
  levels: new Map<string, LevelPass>(),
}));

/**
 * Two separable passes give `copy.glsl`'s sums: emulating its shared memory cost 433 ms a frame on SwiftShader.
 * @perFrame
 */
export function drawGlowLevel(gl: THREE.WebGLRenderer, level: GlowLevel): void {
  const passes = glowPassesFor(gl);
  const isFirst = level.firstPass !== undefined;
  const isDrawn = !level.source.isTopFirst;
  const rowsKey = isFirst ? (isDrawn ? 'firstDrawn' : 'first') : isDrawn ? 'drawn' : 'later';
  let rows = passes.rows.get(rowsKey);
  if (!rows) passes.rows.set(rowsKey, (rows = rowsPass(isFirst, isDrawn)));
  const usesAutoExposure = level.firstPass?.autoExposure !== undefined;
  const levelKey = isFirst ? (usesAutoExposure ? 'autoExposed' : 'first') : 'later';
  let blur = passes.levels.get(levelKey);
  if (!blur) passes.levels.set(levelKey, (blur = levelPass(isFirst, usesAutoExposure)));
  drawRows(gl, rows, level);
  drawLevel(gl, blur, level);
}

/** @perFrame */
function setSection(section: Section, { dest, firstPass }: GlowLevel): void {
  section.width.value = dest.width;
  section.height.value = dest.height;
  section.luminanceCap.value = firstPass?.luminanceCap ?? 0;
}

/**
 * Points the pass at the level's source for one draw, so the pass holds no frame's texture after.
 * @perFrame
 */
function drawRows(gl: THREE.WebGLRenderer, pass: RowsPass, level: GlowLevel): void {
  setSection(pass.section, level);
  const placeholder = pass.source.value;
  pass.source.value = level.source.texture;
  try {
    drawPassMesh(gl, pass.mesh, level.rows);
  } finally {
    pass.source.value = placeholder;
  }
}

/** @perFrame */
function drawLevel(gl: THREE.WebGLRenderer, pass: LevelPass, level: GlowLevel): void {
  setSection(pass.section, level);
  const { values } = pass;
  values.strength.value = level.strength;
  const firstPass = level.firstPass;
  if (firstPass) {
    values.exposure.value = firstPass.exposure;
    values.bloom.value = firstPass.bloom;
    values.hdrThreshold.value = firstPass.hdrBleedThreshold;
    values.hdrScale.value = firstPass.hdrBleedScale;
    if (firstPass.autoExposure) values.autoExposureScale.value = firstPass.autoExposure.scale;
  }
  const rowsPlaceholder = pass.rows.value;
  const luminancePlaceholder = pass.luminance.value;
  pass.rows.value = level.rows.texture;
  if (firstPass?.autoExposure) pass.luminance.value = firstPass.autoExposure.luminance;
  try {
    drawPassMesh(gl, pass.mesh, level.dest);
  } finally {
    pass.rows.value = rowsPlaceholder;
    pass.luminance.value = luminancePlaceholder;
  }
}
