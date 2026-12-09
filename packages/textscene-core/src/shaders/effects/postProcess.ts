/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import type { DofBlur, DofBokeh } from '../../godot/rendering/environment/depthOfField.js';
import { GLOW_LEVEL_CUTOFF, GLOW_LEVELS } from '../../godot/rendering/environment/glow.js';
import { POST_PROCESS_EFFECTS_MIN_SIZE } from '../../godot/rendering/environment/toneMapping.js';
import { BokehDof, type DofView } from './bokehDof.js';
import type { ChainSource } from './effectDispatch.js';
import { drawGlowLevel, type GlowFirstPass } from './gaussianGlow.js';
import { LuminanceBuffers, reduceLuminance } from './luminance.js';
import {
  glowLevelName,
  toneMapDraw,
  toneMapVariantKey,
  type ToneMapDraw,
  type ToneMapVariant,
} from './toneMapDraw.js';
import {
  toneMapFlags,
  toneMapGlowMode,
  toneMapParams,
  toneMapWeighedGlowLevels,
  type ToneMapSettings,
} from './toneMapParams.js';

/** The environment's glow (`renderer_scene_render_rd.cpp:575-613`). */
export interface PostProcessGlow {
  /** The seven level weights, finest first. */
  readonly levels: readonly number[];
  readonly strength: number;
  readonly bloom: number;
  readonly hdrBleedThreshold: number;
  readonly hdrBleedScale: number;
  readonly luminanceCap: number;
  readonly blendMode: number;
  /** `glow_mix` under MIX, `glow_intensity` otherwise. */
  readonly intensity: number;
  /** Zero without a map. */
  readonly mapStrength: number;
  readonly map?: THREE.Texture;
  /** `rendering/environment/glow/upscale_mode` above Linear. */
  readonly usesBicubicUpscale: boolean;
}

/** An enabled auto exposure (`camera_attributes.cpp:247-255`). */
export interface PostProcessAutoExposure {
  readonly scale: number;
  readonly minLuminance: number;
  readonly maxLuminance: number;
  readonly speed: number;
}

/** A colour correction texture through both of Godot's views of it (`renderer_scene_render_rd.cpp:754`). */
export interface ColorCorrection {
  readonly raw: THREE.Texture;
  /** The view that decodes sRGB, which a pass that stores linear values samples. */
  readonly decoding: THREE.Texture;
  readonly isOneDimensional: boolean;
}

/** A depth of field: the camera attributes' blur, the project's bokeh and the view it blurs. */
export interface PostProcessDof {
  readonly blur: DofBlur;
  readonly bokeh: DofBokeh;
  readonly view: DofView;
}

/** What one frame's post process reads of the environment, the camera attributes and the viewport. */
export interface PostProcessSettings {
  readonly depthOfField?: PostProcessDof;
  readonly glow?: PostProcessGlow;
  readonly autoExposure?: PostProcessAutoExposure;
  readonly toneMapper: number;
  readonly toneMapperParams: readonly [number, number, number, number];
  readonly exposure: number;
  readonly white: number;
  readonly adjustments?: {
    readonly brightness: number;
    readonly contrast: number;
    readonly saturation: number;
  };
  readonly colorCorrection?: ColorCorrection;
  readonly usesFxaa: boolean;
  readonly usesDebanding: boolean;
  /** The viewport's transparent background: the pass writes the frame's alpha, else alpha 1. */
  readonly keepsAlpha: boolean;
}

/** The frame the world drew, which stores its bottom row first. */
export type Frame = Pick<THREE.WebGLRenderTarget, 'texture' | 'width' | 'height'>;

/** The image the passes after the depth of field read: the drawn frame, or the depth of field's target. */
type ChainFrame = Frame & ChainSource;

/** The blur texture's levels, a target each: a draw samples no level of the texture it writes (RGBA16F). */
function glowLevelTargets(frame: Frame): THREE.WebGLRenderTarget[] {
  return glowTargets(frame, 'PostProcess::glow', { type: THREE.HalfFloatType, depthBuffer: false });
}

/** Each level's horizontal blur, which its vertical pass reads texel by texel. */
function glowRowTargets(frame: Frame): THREE.WebGLRenderTarget[] {
  return glowTargets(frame, 'PostProcess::glowRows', {
    type: THREE.FloatType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
}

/**
 * The last level a weight reaches, or -1 (`renderer_scene_render_rd.cpp:586-591`).
 * @perFrame
 */
function lastWeightedLevel(weights: readonly number[]): number {
  for (let level = weights.length - 1; level >= 0; level -= 1)
    if (weights[level]! > GLOW_LEVEL_CUTOFF) return level;
  return -1;
}

function glowTargets(
  { width, height }: Frame,
  name: string,
  options: THREE.RenderTargetOptions
): THREE.WebGLRenderTarget[] {
  const [levelWidth, levelHeight] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
  return Array.from({ length: glowMipCount(width, height) }, (_, level) => {
    const target = new THREE.WebGLRenderTarget(
      Math.max(1, levelWidth >> level),
      Math.max(1, levelHeight >> level),
      options
    );
    target.texture.name = name;
    return target;
  });
}

/** Required mipmaps less one: the blur texture is half the frame (`render_scene_buffers_rd.cpp:519-532`). */
function glowMipCount(width: number, height: number): number {
  return Math.max(1, Math.floor(Math.log2(Math.max(width, height))) - 1);
}

const sizeOf = ({ width, height }: THREE.WebGLRenderTarget): [number, number] => [width, height];

/** One view's post process (`renderer_scene_render_rd.cpp:549-805`). Written only by `render`. */
export class PostProcess {
  private luminance: LuminanceBuffers | null = null;
  private glowLevels: THREE.WebGLRenderTarget[] = [];
  private glowRows: THREE.WebGLRenderTarget[] = [];
  /** The auto exposure the luminance last adapted under: a new one sets the luminance outright. */
  private adaptedUnder: PostProcessAutoExposure | null = null;
  private readonly toneMaps = new Map<number, ToneMapDraw>();
  private readonly dof = new BokehDof();

  /**
   * Sets the next frame's luminance outright, as a new auto exposure does.
   * @perFrame
   */
  restartAdaptation(): void {
    this.adaptedUnder = null;
  }

  /** Draws `frame` into `target`, the canvas for null. `timeStep` is the seconds since the last frame. */
  render(
    gl: THREE.WebGLRenderer,
    frame: Frame,
    target: THREE.WebGLRenderTarget | null,
    settings: PostProcessSettings,
    timeStep: number
  ): void {
    drawOffscreen(gl, () => {
      const { width, height } = frame;
      const canUseEffects = width >= POST_PROCESS_EFFECTS_MIN_SIZE && height >= POST_PROCESS_EFFECTS_MIN_SIZE;
      const dof = canUseEffects ? settings.depthOfField : undefined;
      const chainFrame = dof
        ? {
            texture: this.dof.draw(gl, frame, dof.blur, dof.bokeh, dof.view),
            width,
            height,
            isTopFirst: true,
          }
        : { texture: frame.texture, width, height, isTopFirst: false };
      if (canUseEffects) this.afterDof(gl, chainFrame, target, settings, timeStep);
      else this.toneMap(gl, chainFrame, target, settings, undefined, undefined, false);
    });
  }

  private afterDof(
    gl: THREE.WebGLRenderer,
    frame: ChainFrame,
    target: THREE.WebGLRenderTarget | null,
    settings: PostProcessSettings,
    timeStep: number
  ): void {
    const luminance = settings.autoExposure && this.reduce(gl, frame, settings.autoExposure, timeStep);
    const glowSize = settings.glow && this.blurGlow(gl, frame, settings, luminance);
    this.toneMap(gl, frame, target, settings, luminance, glowSize, true);
  }

  private reduce(
    gl: THREE.WebGLRenderer,
    frame: ChainFrame,
    autoExposure: PostProcessAutoExposure,
    timeStep: number
  ): THREE.Texture {
    const buffers = this.luminanceFor(frame);
    const isSet = autoExposure !== this.adaptedUnder;
    this.adaptedUnder = autoExposure;
    reduceLuminance(gl, frame, buffers, {
      minLuminance: autoExposure.minLuminance,
      maxLuminance: autoExposure.maxLuminance,
      adjust: autoExposure.speed * timeStep,
      isSet,
    });
    return buffers.current.texture;
  }

  /** Blurs `frame` into each glow level up to the last weighted one, returning the first level's size. */
  private blurGlow(
    gl: THREE.WebGLRenderer,
    frame: ChainFrame,
    settings: PostProcessSettings,
    luminance: THREE.Texture | undefined
  ): [number, number] {
    const glow = settings.glow!;
    const levels = this.glowLevelsFor(frame);
    const rows = this.glowRows;
    const firstPass: GlowFirstPass = {
      luminanceCap: glow.luminanceCap,
      exposure: settings.exposure,
      bloom: glow.bloom,
      hdrBleedThreshold: glow.hdrBleedThreshold,
      hdrBleedScale: glow.hdrBleedScale,
      ...(luminance && { autoExposure: { luminance, scale: settings.autoExposure!.scale } }),
    };
    drawGlowLevel(gl, {
      source: frame,
      dest: levels[0]!,
      rows: rows[0]!,
      strength: glow.strength,
      firstPass,
    });
    const lastLevel = Math.min(lastWeightedLevel(glow.levels), levels.length - 1);
    for (let level = 1; level <= lastLevel; level += 1) {
      const source = { texture: levels[level - 1]!.texture, isTopFirst: true };
      drawGlowLevel(gl, { source, dest: levels[level]!, rows: rows[level]!, strength: glow.strength });
    }
    return sizeOf(levels[0]!);
  }

  private toneMap(
    gl: THREE.WebGLRenderer,
    frame: ChainFrame,
    target: THREE.WebGLRenderTarget | null,
    settings: PostProcessSettings,
    luminance: THREE.Texture | undefined,
    glowSize: [number, number] | undefined,
    canUseEffects: boolean
  ): void {
    const glow = canUseEffects ? settings.glow : undefined;
    const colorCorrection = canUseEffects ? settings.colorCorrection : undefined;
    const adjustments = canUseEffects ? settings.adjustments : undefined;
    const toneMap: ToneMapSettings = {
      ...(glow &&
        glowSize && {
          glow: {
            mode: glow.blendMode,
            intensity: glow.intensity,
            mapStrength: glow.mapStrength,
            levels: glow.levels,
            textureSize: glowSize,
          },
        }),
      toneMapper: settings.toneMapper,
      toneMapperParams: settings.toneMapperParams,
      exposure: settings.exposure,
      white: settings.white,
      ...(luminance && { autoExposureScale: settings.autoExposure!.scale }),
      ...(adjustments && {
        adjustments: [adjustments.brightness, adjustments.contrast, adjustments.saturation],
      }),
      usesColorCorrection: Boolean(adjustments && colorCorrection),
      usesFxaa: settings.usesFxaa,
      usesDebanding: settings.usesDebanding,
      textureSize: [frame.width, frame.height],
      convertsToSrgb: storesSrgb(gl, target),
    };
    const draw = this.toneMapFor({
      usesBicubicGlow: glow?.usesBicubicUpscale ?? false,
      usesOneDimensionalLut: colorCorrection?.isOneDimensional ?? false,
      isOpaque: !settings.keepsAlpha,
      isFrameTopFirst: frame.isTopFirst,
      isEncodedOnWrite: isEncodedOnWrite(target),
      flags: toneMapFlags(toneMap),
      toneMapper: toneMap.toneMapper,
      glowMode: toneMapGlowMode(toneMap),
      weighedGlowLevels: toneMapWeighedGlowLevels(toneMap),
    });
    const values = {
      ...toneMapParams(toneMap),
      source_color: frame.texture,
      ...(luminance && { source_auto_exposure: luminance }),
      ...(glow && this.glowLevelTextures()),
      ...(glow?.map && { glow_map: glow.map }),
      ...(adjustments &&
        colorCorrection && {
          source_color_correction: toneMap.convertsToSrgb ? colorCorrection.raw : colorCorrection.decoding,
        }),
    };
    drawCompute(gl, draw, values, target);
  }

  private luminanceFor({ width, height }: Frame): LuminanceBuffers {
    const held = this.luminance;
    if (held && held.size[0] === width && held.size[1] === height) return held;
    held?.dispose();
    this.adaptedUnder = null;
    return (this.luminance = new LuminanceBuffers([width, height]));
  }

  private glowLevelsFor(frame: Frame): THREE.WebGLRenderTarget[] {
    const first = this.glowLevels[0];
    if (first?.width === Math.max(1, frame.width >> 1) && first.height === Math.max(1, frame.height >> 1))
      return this.glowLevels;
    this.disposeGlow();
    this.glowRows = glowRowTargets(frame);
    return (this.glowLevels = glowLevelTargets(frame));
  }

  /** Each glow level by its tone map name. A level past the last reads the last, as a sampler clamps. */
  private glowLevelTextures(): Record<string, THREE.Texture> {
    const last = this.glowLevels.length - 1;
    return Object.fromEntries(
      Array.from({ length: GLOW_LEVELS }, (_, level) => [
        glowLevelName(level),
        this.glowLevels[Math.min(level, last)]!.texture,
      ])
    );
  }

  private disposeGlow(): void {
    for (const level of this.glowLevels) level.dispose();
    for (const rows of this.glowRows) rows.dispose();
    this.glowLevels = [];
    this.glowRows = [];
  }

  private toneMapFor(variant: ToneMapVariant): ToneMapDraw {
    const key = toneMapVariantKey(variant);
    const held = this.toneMaps.get(key);
    if (held) return held;
    const draw = toneMapDraw(variant);
    this.toneMaps.set(key, draw);
    return draw;
  }

  dispose(): void {
    this.dof.dispose();
    this.luminance?.dispose();
    this.disposeGlow();
    for (const draw of this.toneMaps.values()) disposeToneMap(draw);
    this.toneMaps.clear();
  }
}

/** Whether `target` keeps sRGB, as Godot's non-HDR target does (`renderer_scene_render_rd.cpp:748`). */
function storesSrgb(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): boolean {
  const colorSpace = target ? target.texture.colorSpace : gl.outputColorSpace;
  return colorSpace === THREE.SRGBColorSpace || isEncodedOnWrite(target);
}

function isEncodedOnWrite(target: THREE.WebGLRenderTarget | null): boolean {
  return target?.texture.internalFormat === 'SRGB8_ALPHA8';
}

function disposeToneMap({ mesh }: ToneMapDraw): void {
  mesh.geometry.dispose();
  mesh.material.dispose();
}
