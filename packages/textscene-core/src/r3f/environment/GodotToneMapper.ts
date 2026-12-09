import * as THREE from 'three';
import type { GlowParams } from '../../resources/environment/godotGlow';
import type { AutoExposure } from '../../resources/cameraattributes/types';
import type { EnvironmentAdjustments, EnvironmentSettings } from '../../resources/environment/types';
import type { ViewSampler } from '../../resources/textures/textureView';
import {
  resolvedWhite,
  TONEMAP_AGX_CONTRAST_DEFAULT,
  toneMapperParams,
} from '../../godot/rendering/environment/toneMapping.js';
import type { ColorCorrection, PostProcess, PostProcessSettings } from '../../shaders/effects/postProcess.js';
import type { DofView } from '../../shaders/effects/bokehDof.js';
import type { DofBlur, DofBokeh } from '../../godot/rendering/environment/depthOfField.js';
import type { ViewWork } from '../../resources/viewWork.js';
import { isViewWorking } from '../sceneWork.js';

export type ToneMapperToneMapping = Pick<EnvironmentSettings['toneMapping'], 'mode' | 'white'> &
  Partial<Pick<EnvironmentSettings['toneMapping'], 'agxContrast'>>;

/** What a viewport's post process reads: one field per `tonemap.glsl` flag group, null clearing it. */
export interface ToneMapperOptions {
  /** Null when the environment has no glow: `FLAG_USE_GLOW` clear. */
  glow: GlowParams | null;
  toneMapping: ToneMapperToneMapping;
  /** Null when `adjustment_enabled` is false: `FLAG_USE_BCS` clear. */
  adjustments: EnvironmentAdjustments | null;
  /** Null for none and while it loads: `FLAG_USE_COLOR_CORRECTION` clear. */
  colorCorrection: ColorCorrection | null;
  /** `rendering/viewport/transparent_background`: the pass writes the frame's alpha through. */
  transparentBackground: boolean;
  /** `rendering/environment/glow/upscale_mode` above Linear (`renderer_scene_render_rd.cpp:1717`). */
  usesBicubicGlowUpscale: boolean;
  /** Null when the camera attributes hold no auto exposure: `FLAG_USE_AUTO_EXPOSURE` clear. */
  autoExposure: AutoExposure | null;
  /** Godot `tonemap_exposure`. */
  exposure: number;
  /** Null when nothing blurs or the background is transparent (`renderer_scene_render_rd.cpp:493`). */
  dof: { blur: DofBlur; bokeh: DofBokeh } | null;
  /** `use_debanding`: every target here stores 8-bit values (`renderer_scene_render_rd.cpp:784-797`). */
  usesDebanding: boolean;
  /** The viewport's `screen_space_aa` at FXAA (`renderer_scene_render_rd.cpp:718`). */
  usesFxaa: boolean;
}

/** The chain's settings for `options`, with `glowMap` as the environment's `glow_map`. */
function postProcessSettingsOf(
  options: ToneMapperOptions,
  glowMap: THREE.Texture | null
): PostProcessSettings {
  const { glow, toneMapping, adjustments, autoExposure } = options;
  const agxContrast = toneMapping.agxContrast ?? TONEMAP_AGX_CONTRAST_DEFAULT;
  return {
    ...(glow && {
      glow: {
        levels: glow.levels,
        strength: glow.strength,
        bloom: glow.bloom,
        hdrBleedThreshold: glow.hdrThreshold,
        hdrBleedScale: glow.hdrScale,
        luminanceCap: glow.luminanceCap,
        blendMode: glow.blendMode,
        intensity: glow.intensity,
        mapStrength: glowMap ? glow.mapStrength : 0,
        ...(glowMap && { map: glowMap }),
        usesBicubicUpscale: options.usesBicubicGlowUpscale,
      },
    }),
    ...(autoExposure && { autoExposure }),
    toneMapper: toneMapping.mode,
    toneMapperParams: toneMapperParams(toneMapping.mode, toneMapping.white, agxContrast),
    exposure: options.exposure,
    white: resolvedWhite(toneMapping.mode, toneMapping.white),
    ...(adjustments && { adjustments }),
    ...(options.colorCorrection && { colorCorrection: options.colorCorrection }),
    usesFxaa: options.usesFxaa,
    usesDebanding: options.usesDebanding,
    keepsAlpha: options.transparentBackground,
  };
}

/** A view's post process, kept across option changes so its variants and luminance live with the view. */
export class GodotToneMapper {
  /** Null until the first `setOptions`: the tone mapper draws nothing before it. */
  private options: ToneMapperOptions | null = null;
  private glowMap: THREE.Texture | null = null;
  private settings: PostProcessSettings | null = null;
  /** When the last frame drew, which paces the auto exposure. */
  private lastFrameAt: number | null = null;
  private wasViewWorking = false;

  /** Owns `chain`, which it disposes. `work` is the view's loads, null outside a view. */
  constructor(
    private readonly chain: PostProcess,
    private readonly work: ViewWork | null
  ) {}

  /** Draws the next frame with `options`. A uniform-only change compiles nothing. */
  setOptions(options: ToneMapperOptions): void {
    this.options = options;
    this.settings = postProcessSettingsOf(options, this.glowMap);
  }

  /** Scales the glow by `map`. The caller owns `map`. */
  setGlowMap(map: THREE.Texture): void {
    this.glowMap = map;
    if (this.options) this.settings = postProcessSettingsOf(this.options, map);
  }

  /** Leaves the glow unscaled: the state while the map loads. */
  clearGlowMap(): void {
    this.glowMap = null;
    if (this.options) this.settings = postProcessSettingsOf(this.options, null);
  }

  /** Post-processes `frame` into `target`, the canvas for null. `camera` places the depth of field. */
  render(
    renderer: THREE.WebGLRenderer,
    frame: THREE.WebGLRenderTarget,
    target: THREE.WebGLRenderTarget | null,
    camera: THREE.Camera | null
  ): void {
    if (!this.options || !this.settings) return;
    const now = performance.now();
    const timeStep = this.lastFrameAt === null ? 0 : (now - this.lastFrameAt) / 1000;
    this.lastFrameAt = now;
    this.restartAdaptationWhileLoading();
    const { dof } = this.options;
    const view = dof && frame.depthTexture && camera && dofViewOf(frame.depthTexture, camera);
    const settings = view ? { ...this.settings, depthOfField: { ...dof, view } } : this.settings;
    this.chain.render(renderer, frame, target, settings, timeStep);
  }

  /**
   * Godot draws no frame before its scene loads, so the luminance sets outright until a frame after it.
   * @perFrame
   */
  private restartAdaptationWhileLoading(): void {
    const isWorking = isViewWorking(this.work);
    if (isWorking || this.wasViewWorking) this.chain.restartAdaptation();
    this.wasViewWorking = isWorking;
  }

  dispose(): void {
    this.chain.dispose();
  }
}

/** The view `camera` draws `depth` through, null for a camera with no planes. */
function dofViewOf(depth: THREE.Texture, camera: THREE.Camera): DofView | null {
  const projected = camera as Partial<THREE.PerspectiveCamera & THREE.OrthographicCamera>;
  if (projected.near === undefined || projected.far === undefined) return null;
  return {
    depth,
    zNear: projected.near,
    zFar: projected.far,
    isOrthogonal: projected.isOrthographicCamera === true,
  };
}

/**
 * What Godot samples of the glow map: the raw texels, through the texture's non-sRGB view
 * (`renderer_scene_render_rd.cpp:707`), clamped (`tone_mapper.cpp:177`).
 */
export const GLOW_MAP_SAMPLER: ViewSampler = {
  colorSpace: THREE.NoColorSpace,
  wrap: THREE.ClampToEdgeWrapping,
};

/** Godot's linear sampler that clamps, without mipmaps (`tone_mapper.cpp:177`), through each colour view. */
const LINEAR_CLAMPED = {
  wrap: THREE.ClampToEdgeWrapping,
  filter: {
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
    generateMipmaps: false,
    anisotropy: 1,
  },
} as const;
export const COLOR_CORRECTION_SAMPLERS: Readonly<Record<'raw' | 'decoding', ViewSampler>> = {
  raw: { colorSpace: THREE.NoColorSpace, ...LINEAR_CLAMPED },
  decoding: { colorSpace: THREE.SRGBColorSpace, ...LINEAR_CLAMPED },
};
