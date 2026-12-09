/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { float, int, ivec2, screenCoordinate, screenSize, uniform, vec2 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { shaderUvTexture } from '../uniforms/shaderUvTexture.js';
import { readAsStored } from '../language/readAsStored.js';
import { drawPassMesh } from '../template/compute/drawCompute.js';
import { passMesh } from '../template/compute/emitComputePass.js';
import { COPY_GAUSSIAN_KERNEL } from '../../godot/rendering/copyEffects.js';
import { blurredWith, pairedEdge } from './gaussianTaps.js';
import type { Vec4 } from '../tslTypes.js';

/** A region of a level, in its texels. */
export interface LevelRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One level of `CopyEffects::gaussian_blur` (`copy_effects.cpp:738-775`). */
export interface BlurLevel {
  /** The texture the level blurs, read at `sourceLevel`: the level before, or the target's colour. */
  readonly source: THREE.Texture;
  readonly sourceLevel: number;
  /** The horizontal sums of each row, as big as the level: 32-bit, as Godot's shared `temp_cache` is. */
  readonly rows: THREE.WebGLRenderTarget;
  /** Takes the texels inside `region` of its level `destLevel` and keeps the others. */
  readonly dest: THREE.WebGLRenderTarget;
  readonly destLevel: number;
  /** `section.xy`: the corner the dispatch starts from, which pairs the edge taps. */
  readonly region: LevelRegion;
}

type Int = ReturnType<typeof int>;

/** WebGL's `gl_FragCoord`, which three flips into its screen coordinate (r187 `ScreenNode.js:160`). */
const fragCoord = vec2(screenCoordinate.x, screenSize.y.sub(screenCoordinate.y));

/** @notPerFrame a pass is built once per renderer */
function sectionUniforms() {
  return { width: uniform(1, 'int'), height: uniform(1, 'int'), x: uniform(0, 'int'), y: uniform(0, 'int') };
}

type Section = ReturnType<typeof sectionUniforms>;

/**
 * `copy.glsl:99-152`: the cache loads and the horizontal pass, one row of the level.
 * @notPerFrame a pass is built once per renderer
 */
function rowsPass() {
  const section = sectionUniforms();
  const source = shaderUvTexture(new THREE.Texture());
  readAsStored(source);
  const sourceLevel = uniform(0, 'int');
  const [x, y] = [int(fragCoord.x), int(fragCoord.y)];
  const size = vec2(float(section.width), float(section.height));
  const entry = (offset: number) => {
    const texel = vec2(
      float(pairedEdge(x.add(offset) as unknown as Int, section.width as unknown as Int, section.x as never)),
      float(y)
    );
    return source
      .sample(texel.add(0.5).div(size) as never)
      .level(float(sourceLevel) as never) as unknown as Vec4;
  };
  return {
    mesh: passMesh(blurredWith(COPY_GAUSSIAN_KERNEL, entry) as unknown as Node),
    section,
    source,
    sourceLevel,
  };
}

/**
 * `copy.glsl:163-202`: the vertical pass over the rows.
 * @notPerFrame a pass is built once per renderer
 */
function levelPass() {
  const section = sectionUniforms();
  const rows = shaderUvTexture(new THREE.Texture());
  readAsStored(rows);
  const [x, y] = [int(fragCoord.x), int(fragCoord.y)];
  const row = (offset: number) =>
    rows.load(
      ivec2(
        x as never,
        pairedEdge(
          y.add(offset) as unknown as Int,
          section.height as unknown as Int,
          section.y as never
        ) as never
      ) as never
    ) as unknown as Vec4;
  return { mesh: passMesh(blurredWith(COPY_GAUSSIAN_KERNEL, row) as unknown as Node), section, rows };
}

type RowsPass = ReturnType<typeof rowsPass>;
type LevelPass = ReturnType<typeof levelPass>;

/** Each renderer's two passes, built at first use. */
const blurPassesFor = perObject(() => ({ rows: null as RowsPass | null, level: null as LevelPass | null }));

/** @perFrame */
function setSection(section: Section, { rows, region }: BlurLevel): void {
  section.width.value = rows.width;
  section.height.value = rows.height;
  section.x.value = region.x;
  section.y.value = region.y;
}

/**
 * Two passes give `copy.glsl`'s sums (ADR-0112). The level pass writes only `region`, as Godot
 * dispatches over it.
 * @perFrame
 */
export function drawBlurLevel(gl: THREE.WebGLRenderer, level: BlurLevel): void {
  const passes = blurPassesFor(gl);
  const rows = (passes.rows ??= rowsPass());
  const blur = (passes.level ??= levelPass());
  drawRows(gl, rows, level);
  drawLevel(gl, blur, level);
}

/**
 * Points the pass at the level's source for one draw, so the pass holds no frame's texture after.
 * The target's colour is stored nearest, so the draw turns on Godot's linear sampler
 * (`copy_effects.cpp:756`): each driver then filters as it filters for Godot.
 */
function drawRows(gl: THREE.WebGLRenderer, pass: RowsPass, level: BlurLevel): void {
  setSection(pass.section, level);
  pass.sourceLevel.value = level.sourceLevel;
  const placeholder = pass.source.value;
  pass.source.value = level.source;
  const { source } = level;
  const context = gl.getContext() as WebGL2RenderingContext;
  const handle = storageOf(gl, source);
  const linear = level.sourceLevel > 0 ? context.LINEAR_MIPMAP_NEAREST : context.LINEAR;
  setFilters(gl, handle, linear, context.LINEAR);
  scissorReadRows(level);
  try {
    drawPassMesh(gl, pass.mesh, level.rows);
  } finally {
    level.rows.scissorTest = false;
    setFilters(gl, handle, glFilterOf(context, source.minFilter), glFilterOf(context, source.magFilter));
    pass.source.value = placeholder;
  }
}

/** The rows a level pass reads: past the region by its taps and the pair beside the last one. */
const READ_ROWS_PAST_REGION = COPY_GAUSSIAN_KERNEL.length;

/**
 * Draws only the rows the level pass reads, as Godot loads only its groups' tiles (`copy.glsl:99-105`).
 * @perFrame
 */
function scissorReadRows({ rows, region }: BlurLevel): void {
  const top = Math.max(region.y - READ_ROWS_PAST_REGION, 0);
  const bottom = Math.min(region.y + region.height + READ_ROWS_PAST_REGION, rows.height);
  rows.scissor.set(region.x, top, region.width, bottom - top);
  rows.scissorTest = true;
}

function drawLevel(gl: THREE.WebGLRenderer, pass: LevelPass, level: BlurLevel): void {
  setSection(pass.section, level);
  const { dest, destLevel, region } = level;
  const placeholder = pass.rows.value;
  pass.rows.value = level.rows.texture;
  dest.scissor.set(region.x, region.y, region.width, region.height);
  dest.scissorTest = true;
  try {
    drawPassMesh(gl, pass.mesh, dest, 0, destLevel);
  } finally {
    dest.scissorTest = false;
    pass.rows.value = placeholder;
  }
}

/** @perFrame */
function storageOf(gl: THREE.WebGLRenderer, texture: THREE.Texture): WebGLTexture {
  return (gl.properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture;
}

/**
 * The GL filter of one of three's filters, to restore a texture's own after the draw.
 * @perFrame
 */
function glFilterOf(context: WebGL2RenderingContext, filter: THREE.TextureFilter): number {
  switch (filter) {
    case THREE.NearestFilter:
      return context.NEAREST;
    case THREE.NearestMipmapNearestFilter:
      return context.NEAREST_MIPMAP_NEAREST;
    case THREE.NearestMipmapLinearFilter:
      return context.NEAREST_MIPMAP_LINEAR;
    case THREE.LinearMipmapNearestFilter:
      return context.LINEAR_MIPMAP_NEAREST;
    case THREE.LinearMipmapLinearFilter:
      return context.LINEAR_MIPMAP_LINEAR;
    default:
      return context.LINEAR;
  }
}

// Binds through three's state so its binding cache stays true.
/** @perFrame */
function setFilters(gl: THREE.WebGLRenderer, handle: WebGLTexture, min: number, mag: number): void {
  const context = gl.getContext();
  gl.state.bindTexture(context.TEXTURE_2D, handle);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, min);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, mag);
}
