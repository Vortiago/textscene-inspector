import type { ShaderGlobalsSource } from '../../shaders/uniforms/projectGlobals';
import type * as THREE from 'three';
import type { ProjectSampling } from '../../shaders/uniforms/samplerState';
import type { SamplerValue } from '../../shaders/uniforms/samplerUniform';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import type { SkyLight } from '../../shaders/sky/skyBindings';
import type { CubemapToneMapping } from '../../shaders/sky/cubemapSkyBindings';
import type { Sky } from './types';
import type { FastFilterQuality } from '../../godot/rendering/environment/skyReflection';
import type { SkyLayers } from '../../shaders/sky/radiance/octmapArrays';
import type { RadianceInPlace } from '../../shaders/sky/radiance/octmapRadiance';
import type { SkyBackdrop } from '../../r3f/sky/skyBackground';

export type { SkyLight } from '../../shaders/sky/skyBindings';

/** The ambient, the reflections and the fogs read the sky's own radiance (`reflection_source`). */
export interface SkyEnvironment {
  /** The sky at each pixel behind the scene, or null for a sky that does not paint the background. */
  background: SkyBackdrop | null;
  /** Godot's radiance layers, which its ambient, its reflections and the fogs read. */
  layers: SkyLayers;
  /** GLES3's filtered radiance cube, which a gl_compatibility surface reads instead of the layers. */
  radianceCube?: THREE.CubeTexture;
  /** The bake of the layers in place, absent for a sky no render dirties after its build. */
  radianceInPlace?: RadianceInPlace;
  /** Shows `lights` to the background and to the next bake, absent for a sky that reads none. */
  setLights?: (lights: readonly SkyLight[]) => void;
  /** Frees the background and the layers. */
  dispose: () => void;
}

export interface SkyEnvironmentInput {
  sky: Sky;
  lights: readonly SkyLight[];
  /** Whether the sky paints the background. */
  asBackground: boolean;
  /** The scale a surface reads the radiance at, `scene.environmentIntensity`. */
  energy: number;
  /** The sky shader's loaded texture parameters, by uniform name. */
  textures?: Readonly<Record<string, SamplerValue>>;
  /** The sky shader's parse options: the project's rendering method, the varying slots, the decoders. */
  shaderOptions?: ProjectShaderOptions;
  /** The project's filter settings, for the sky's samplers and each surface's read of the layers. */
  sampling?: ProjectSampling;
  /** The table a real-time bake's fast filter reads, Godot's low-quality one when left out. */
  fastFilterQuality?: FastFilterQuality;
  /** The environment's tone mapping, which a gl_compatibility project bakes into its radiance cube. */
  toneMapping?: CubemapToneMapping;
  /** The project's globals as the tree sets them, which a `global uniform` reads; the default buffer's without. */
  globals?: ShaderGlobalsSource;
}
