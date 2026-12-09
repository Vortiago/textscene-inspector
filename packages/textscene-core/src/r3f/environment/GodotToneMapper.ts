import * as THREE from 'three';
import { glowLevelCap, glowLevelSize, type GlowParams } from '../../resources/environment/godotGlow';
import {
  autoExposedFirstLevelBlurGlsl,
  BLUR_BLURRED_UNIFORM,
  BLUR_SOURCE_UNIFORM,
  firstLevelBlurGlsl,
  GLOW_TEXTURE_SIZE_UNIFORM,
  glowLevelUniform,
  laterLevelBlurGlsl,
  type LevelBlurGlsl,
} from '../../resources/environment/godotGlowPyramid';
import {
  compositeProgram,
  FRAME_UNIFORM,
  GLOW_MAP_UNIFORM,
  RESOLUTION_UNIFORM,
  type CompositeOptions,
} from '../../resources/environment/godotCompositor';
import { LUMINANCE_UNIFORM } from '../../resources/environment/godotLuminance';
import type { ViewSampler } from '../../resources/textures/textureView';
import { defaultWhiteTexture } from '../materials/defaultWhiteTexture';
import { drawFullScreen, drawFullScreenTriangle, fullScreenPass } from '../fullScreenPass';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { createPassTarget } from './passTarget';
import { LuminanceReduction } from './LuminanceReduction';

export class GodotToneMapper {
  private readonly composite: THREE.ShaderMaterial;
  /** Null when the environment has no glow: nothing to gather, nothing to own. */
  private readonly pyramid: GlowPyramid | null;
  /** Null when the camera attributes hold no auto exposure. */
  private readonly luminance: LuminanceReduction | null;

  constructor(options: CompositeOptions) {
    const { fragmentShader, uniforms } = compositeProgram(options);
    this.composite = fullScreenPass(
      'GodotToneMap',
      fragmentShader,
      Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }]))
    );
    this.clearGlowMap();
    this.luminance = options.autoExposure && new LuminanceReduction(options.autoExposure);
    if (this.luminance) this.uniforms[LUMINANCE_UNIFORM]!.value = this.luminance.texture;
    this.pyramid = options.glow
      ? new GlowPyramid(options.glow, this.uniforms, this.luminance?.gainUniforms ?? null)
      : null;
    const resolution = this.uniforms[RESOLUTION_UNIFORM];
    if (resolution) resolution.value = new THREE.Vector2();
  }

  /** The composite's uniforms, by the names `compositeProgram` declares. */
  get uniforms(): Record<string, THREE.IUniform> {
    return this.composite.uniforms;
  }

  /** Samples `map` as the glow map. The caller owns `map`. A no-op when the composite samples no map. */
  setGlowMap(map: THREE.Texture): void {
    const uniform = this.uniforms[GLOW_MAP_UNIFORM];
    if (uniform) uniform.value = map;
  }

  /** Samples white, which leaves the glow unscaled: the state while the map loads. */
  clearGlowMap(): void {
    this.setGlowMap(defaultWhiteTexture());
  }

  setSize(width: number, height: number): void {
    // Only debanding reads the frame size, so a composite without it declares no such uniform.
    (this.uniforms[RESOLUTION_UNIFORM]?.value as THREE.Vector2 | undefined)?.set(width, height);
    this.pyramid?.setSize(width, height);
  }

  /** The bright pass reads the luminance (`renderer_scene_render_rd.cpp:551-607`). Null is the canvas. */
  render(
    renderer: THREE.WebGLRenderer,
    frame: THREE.WebGLRenderTarget,
    target: THREE.WebGLRenderTarget | null
  ): void {
    this.luminance?.reduce(renderer, frame);
    this.pyramid?.build(renderer, frame);
    const frameUniform = this.uniforms[FRAME_UNIFORM]!;
    frameUniform.value = frame.texture;
    drawFullScreenTriangle(renderer, this.composite, target);
    // The world buffer can be replaced and disposed between frames.
    frameUniform.value = null;
  }

  dispose(): void {
    this.luminance?.dispose();
    this.pyramid?.dispose();
    this.composite.dispose();
  }
}

/**
 * What Godot samples of the glow map: the raw texels, through the texture's non-sRGB view
 * (`renderer_scene_render_rd.cpp:707`), clamped (`tone_mapper.cpp:177`).
 */
export const GLOW_MAP_SAMPLER: ViewSampler = {
  colorSpace: THREE.NoColorSpace,
  wrap: THREE.ClampToEdgeWrapping,
};

/** Each level blurs the one above it (`renderer_scene_render_rd.cpp:603-613`). */
class GlowPyramid {
  private readonly levelTargets: THREE.WebGLRenderTarget[] = [];
  /** Each level's horizontal blur, which its vertical pass reads. */
  private readonly horizontalTargets: THREE.WebGLRenderTarget[] = [];
  private readonly firstBlur: LevelBlur;
  private readonly laterBlur: LevelBlur;
  private readonly maxLevel: number;
  private readonly gatheredLevels: number[];
  /** The highest level built and read for the frame size, which `setSize` lowers for a small frame. */
  private topLevel: number;
  /** The composite's size uniform, which `setSize` writes. Null under the Linear upscale mode. */
  private readonly textureSize: THREE.Vector2 | null;
  /** The frame `blurLevels` blurs. Written only by `build`, and read inside that call. */
  private blurRenderer!: THREE.WebGLRenderer;
  private blurInput!: THREE.WebGLRenderTarget;

  /** Binds each gathered level's sampler in `compositeUniforms`, and rebinds it on every resize. */
  constructor(
    glow: GlowParams,
    private readonly compositeUniforms: Record<string, THREE.IUniform>,
    autoExposureUniforms: Record<string, THREE.IUniform> | null
  ) {
    // `glowParamsFor` returns null rather than an empty pyramid, so a `GlowParams`
    // that exists always has at least one weighted level.
    this.maxLevel = glow.maxLevel;
    this.topLevel = glow.maxLevel;
    this.gatheredLevels = glow.gatheredLevels;
    this.firstBlur = autoExposureUniforms
      ? new LevelBlur('First', autoExposedFirstLevelBlurGlsl(glow), autoExposureUniforms)
      : new LevelBlur('First', firstLevelBlurGlsl(glow));
    this.laterBlur = new LevelBlur('Later', laterLevelBlurGlsl(glow));

    for (let level = 0; level <= this.maxLevel; level++) {
      this.levelTargets.push(createPassTarget(`GodotGlow.Level${level}`));
      this.horizontalTargets.push(createPassTarget(`GodotGlow.Horizontal${level}`));
    }
    const sizeUniform = compositeUniforms[GLOW_TEXTURE_SIZE_UNIFORM];
    this.textureSize = sizeUniform ? (sizeUniform.value = new THREE.Vector2()) : null;
    this.rebindLevels();
  }

  /**
   * A level past the cap reads the last level there is. Godot's `textureLod` clamps a lod to the
   * last mip of the glow texture the same way (`tonemap.glsl:384-406`).
   */
  private rebindLevels(): void {
    for (const level of this.gatheredLevels) {
      this.compositeUniforms[glowLevelUniform(level)]!.value =
        this.levelTargets[Math.min(level, this.topLevel)]!.texture;
    }
  }

  setSize(width: number, height: number): void {
    this.topLevel = Math.min(this.maxLevel, glowLevelCap(width, height));
    const glowTexture = glowLevelSize(width, height, 0);
    this.textureSize?.set(glowTexture.width, glowTexture.height);
    for (let level = 0; level < this.levelTargets.length; level++) {
      const size = glowLevelSize(width, height, level);
      this.levelTargets[level]!.setSize(size.width, size.height);
      this.horizontalTargets[level]!.setSize(size.width, size.height);
    }
    this.rebindLevels();
  }

  /**
   * Blurs the frame into level 0 and each level into the next (`renderer_scene_render_rd.cpp:603-613`).
   * @perFrame
   */
  build(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget): void {
    this.blurRenderer = renderer;
    this.blurInput = inputBuffer;
    drawOffscreen(renderer, this.blurLevels);
  }

  /** @perFrame */
  private readonly blurLevels = (): void => {
    for (let level = 0; level <= this.topLevel; level++) {
      const source = level === 0 ? this.blurInput : this.levelTargets[level - 1]!;
      const blur = level === 0 ? this.firstBlur : this.laterBlur;
      blur.draw(this.blurRenderer, source, this.horizontalTargets[level]!, this.levelTargets[level]!);
    }
  };

  dispose(): void {
    for (const target of [...this.levelTargets, ...this.horizontalTargets]) {
      target.dispose();
    }
    this.firstBlur.dispose();
    this.laterBlur.dispose();
  }
}

/** One level's two passes: each pass reads the texture the one before wrote. */
class LevelBlur {
  private readonly horizontal: THREE.ShaderMaterial;
  private readonly vertical: THREE.ShaderMaterial;

  /** `verticalUniforms` are the ones the vertical pass reads besides the horizontal result. */
  constructor(name: string, glsl: LevelBlurGlsl, verticalUniforms: Record<string, THREE.IUniform> = {}) {
    this.horizontal = fullScreenPass(`GodotGlow.${name}Horizontal`, glsl.horizontal, {
      [BLUR_SOURCE_UNIFORM]: { value: null },
    });
    this.vertical = fullScreenPass(`GodotGlow.${name}Vertical`, glsl.vertical, {
      [BLUR_BLURRED_UNIFORM]: { value: null },
      ...verticalUniforms,
    });
  }

  draw(
    renderer: THREE.WebGLRenderer,
    source: THREE.WebGLRenderTarget,
    horizontalTarget: THREE.WebGLRenderTarget,
    destination: THREE.WebGLRenderTarget
  ): void {
    this.horizontal.uniforms[BLUR_SOURCE_UNIFORM]!.value = source.texture;
    drawFullScreen(renderer, this.horizontal, horizontalTarget);
    this.vertical.uniforms[BLUR_BLURRED_UNIFORM]!.value = horizontalTarget.texture;
    drawFullScreen(renderer, this.vertical, destination);
  }

  dispose(): void {
    this.horizontal.dispose();
    this.vertical.dispose();
  }
}
