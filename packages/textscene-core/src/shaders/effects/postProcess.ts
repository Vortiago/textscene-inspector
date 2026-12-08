import * as THREE from 'three';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import type { DofBlur, DofBokeh } from '../../godot/rendering/environment/depthOfField.js';
import { BokehDof, type DofView } from './bokehDof.js';
import type { ChainSource } from './effectDispatch.js';
import { drawGlowLevel, type GlowFirstPass } from './gaussianGlow.js';
import { LuminanceBuffers, reduceLuminance } from './luminance.js';
import { toneMapDraw, type ToneMapDraw, type ToneMapVariant } from './toneMapDraw.js';
import { toneMapParams, type ToneMapSettings } from './toneMapParams.js';

/** The environment's glow, as `render_buffers_post_process` reads it (`renderer_scene_render_rd.cpp:575-613`). */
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

/** The image the passes after the depth of field read: the drawn frame, or the depth of field's own target. */
type ChainFrame = Frame & ChainSource;

/** A glow level is skipped at or below this weight (`renderer_scene_render_rd.cpp:587`). */
const GLOW_LEVEL_CUTOFF = 0.01;

/** Godot draws the blur texture in the scene buffer's RGBA16F (`render_scene_buffers_rd.cpp:531`). */
function glowTarget(width: number, height: number, levels: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(Math.max(1, width >> 1), Math.max(1, height >> 1), {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  target.texture.name = 'PostProcess::glow';
  return withMipLevels(target, levels);
}

/** `Image::get_image_required_mipmaps` less one: the blur texture is half the frame (`render_scene_buffers_rd.cpp:519-532`). */
function glowMipCount(width: number, height: number): number {
  return Math.max(1, Math.floor(Math.log2(Math.max(width, height))) - 1);
}

/**
 * Godot's Forward+ post process of one view after its world draws, `render_buffers_post_process`
 * (`renderer_scene_render_rd.cpp:549-805`): auto exposure, glow, then the tone map into the target.
 * Owns the view's luminance chain and blur texture, sized for the last frame. Written only by `render`.
 */
export class PostProcess {
  private luminance: LuminanceBuffers | null = null;
  private glow: THREE.WebGLRenderTarget | null = null;
  /** A copy of each glow level the next one blurs: WebGL samples no level of the texture a draw writes. */
  private readonly glowSources: THREE.WebGLRenderTarget[] = [];
  /** The auto exposure the luminance last adapted under: a new one sets the luminance outright. */
  private adaptedUnder: PostProcessAutoExposure | null = null;
  private readonly toneMaps = new Map<string, ToneMapDraw>();
  private readonly dof = new BokehDof();

  /**
   * Draws `frame` into `target`, the canvas for null. `timeStep` is the seconds since the last frame,
   * which paces the auto exposure.
   */
  render(
    gl: THREE.WebGLRenderer,
    frame: Frame,
    target: THREE.WebGLRenderTarget | null,
    settings: PostProcessSettings,
    timeStep: number
  ): void {
    drawOffscreen(gl, () => {
      const dof = settings.depthOfField;
      const { width, height } = frame;
      const chainFrame = dof
        ? {
            texture: this.dof.draw(gl, frame, dof.blur, dof.bokeh, dof.view),
            width,
            height,
            isTopFirst: true,
          }
        : { texture: frame.texture, width, height, isTopFirst: false };
      this.afterDof(gl, chainFrame, target, settings, timeStep);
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
    this.toneMap(gl, frame, target, settings, luminance, glowSize);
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
    const target = this.glowFor(frame);
    const weighted = glow.levels.flatMap((weight, level) => (weight > GLOW_LEVEL_CUTOFF ? [level] : []));
    const lastLevel = Math.min(Math.max(-1, ...weighted), target.texture.mipmaps.length - 1);
    const firstPass: GlowFirstPass = {
      luminanceCap: glow.luminanceCap,
      exposure: settings.exposure,
      bloom: glow.bloom,
      hdrBleedThreshold: glow.hdrBleedThreshold,
      hdrBleedScale: glow.hdrBleedScale,
      ...(luminance && { autoExposure: { luminance, scale: settings.autoExposure!.scale } }),
    };
    const sizeOf = (mip: number): [number, number] => [
      Math.max(1, target.width >> mip),
      Math.max(1, target.height >> mip),
    ];
    drawGlowLevel(gl, {
      source: frame,
      dest: { target, size: sizeOf(0) },
      strength: glow.strength,
      firstPass,
    });
    for (let level = 1; level <= lastLevel; level += 1) {
      const source = { texture: this.glowSourceOf(gl, target, level - 1), isTopFirst: true };
      drawGlowLevel(gl, {
        source,
        dest: { target, size: sizeOf(level), mip: level },
        strength: glow.strength,
      });
    }
    return sizeOf(0);
  }

  private toneMap(
    gl: THREE.WebGLRenderer,
    frame: ChainFrame,
    target: THREE.WebGLRenderTarget | null,
    settings: PostProcessSettings,
    luminance: THREE.Texture | undefined,
    glowSize: [number, number] | undefined
  ): void {
    const { glow, colorCorrection, adjustments } = settings;
    const draw = this.toneMapFor({
      usesBicubicGlow: glow?.usesBicubicUpscale ?? false,
      usesOneDimensionalLut: colorCorrection?.isOneDimensional ?? false,
      isOpaque: !settings.keepsAlpha,
      isFrameTopFirst: frame.isTopFirst,
    });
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
    const values = {
      ...toneMapParams(toneMap),
      source_color: frame.texture,
      ...(luminance && { source_auto_exposure: luminance }),
      ...(glow && { source_glow: this.glow!.texture }),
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

  private glowFor({ width, height }: Frame): THREE.WebGLRenderTarget {
    const held = this.glow;
    if (held && held.width === Math.max(1, width >> 1) && held.height === Math.max(1, height >> 1))
      return held;
    held?.dispose();
    return (this.glow = glowTarget(width, height, glowMipCount(width, height)));
  }

  private glowSourceOf(gl: THREE.WebGLRenderer, glow: THREE.WebGLRenderTarget, mip: number): THREE.Texture {
    const [width, height] = [Math.max(1, glow.width >> mip), Math.max(1, glow.height >> mip)];
    const held = this.glowSources[mip];
    if (held?.width !== width || held.height !== height) {
      held?.dispose();
      this.glowSources[mip] = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      });
      gl.initRenderTarget(this.glowSources[mip]!);
    }
    const source = this.glowSources[mip]!;
    gl.copyTextureToTexture(glow.texture, source.texture, null, null, mip, 0);
    return source.texture;
  }

  private toneMapFor(variant: ToneMapVariant): ToneMapDraw {
    const key = JSON.stringify(variant);
    const held = this.toneMaps.get(key);
    if (held) return held;
    const draw = toneMapDraw(variant);
    this.toneMaps.set(key, draw);
    return draw;
  }

  dispose(): void {
    this.dof.dispose();
    this.luminance?.dispose();
    this.glow?.dispose();
    for (const source of this.glowSources) source.dispose();
    this.glowSources.length = 0;
    for (const { mesh } of this.toneMaps.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.toneMaps.clear();
  }
}

/** Whether `target` keeps sRGB values, as Godot's 8-bit target does when it is not HDR (`renderer_scene_render_rd.cpp:748`). */
function storesSrgb(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): boolean {
  const colorSpace = target ? target.texture.colorSpace : gl.outputColorSpace;
  return colorSpace === THREE.SRGBColorSpace;
}
