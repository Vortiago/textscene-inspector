import * as THREE from 'three';
import { warn } from '@textscene/utils/logger';
import { warnOnce } from '../../utils/warnOnce';
import {
  defaultSamplers,
  skyDraws,
  transpileParsedSky,
  type SkyPass,
  type TranspiledSky,
} from '../../shaders/sky/transpileSky';
import { compileSky, type SkyCompile } from '../../shaders/sky/compileSky';
import { unDrawnMessage } from '../../shaders/fault/shaderRefusal';
import { perObject } from '@textscene/utils/perObject';
import { canvasShaderTime } from '../../r3f/shaderTime/canvasShaderTime';
import { LRUCache } from '../LRUCache';
import { GODOT_SAMPLING, type ProjectSampling } from '../../shaders/uniforms/samplerState';
import { SAMPLER_DEFAULTS } from '../../shaders/uniforms/samplerTextures';
import { holdSamplerViews, type SamplerValue } from '../../shaders/uniforms/samplerUniform';
import { changingTexturesOf } from '../../shaders/uniforms/changingBacking';
import { setMaterialParameters } from '../../shaders/uniforms/materialParameters';
import type { BoundNodeMaterial } from '../../shaders/uniforms/boundMaterial';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import { ShaderSkyBackground } from '../../r3f/sky/shaderSkyBackground';
import { keepProgramsCompiled } from '../../r3f/keptPrograms/keptPrograms';
import { isSkyMaterialShader } from '../../shaders/sky/materials/skyMaterialShader';
import { octmapRadianceOf, type SkyOctmapRadiance } from '../../shaders/sky/radiance/bakeSkyRadiance';
import { cappedBake } from '../../shaders/sky/radiance/radianceBake';
import { octmapSkyEnvironment } from './octmapSkyEnvironment';
import { CubeRadiance, withRadianceCube } from './cubeRadiance';
import { transpileCubemapSky, type CubemapSky } from '../../shaders/sky/cubemapSky';
import { rendererOf } from '../../shaders/preprocessor/renderingMethod';
import { skyUsage } from '../../shaders/sky/skyUsage';
import { GODOT_DEFAULT_SKY, GODOT_FOG_SKY } from '../../godot/rendering/environment/skyShader';
import { srgbToLinearColor } from '../../godot/math/color';
import { variant } from '../../godot/variant/value/variant';
import type { Rgba } from '../../godot/math/math';
import type { ShaderSkyProperties, ShaderSkyText } from './types';
import type { SkyEnvironment, SkyEnvironmentInput } from './build';
import { ENVIRONMENT_DEFAULT_TONE_MAPPING } from '../../godot/rendering/environment/toneMapping';
import type { GlobalParameters } from '../../shaders/uniforms/globalParameters';
import { globalParametersOf } from '../../shaders/uniforms/projectGlobals';

/** The sky shader with the built-ins it reads, which decide what draws and bakes it again. */
export function readShaderSky(material: ShaderSkyText, options: ProjectShaderOptions): ShaderSkyProperties {
  const compile = skyCompileOf(material.code, options);
  return { ...material, usage: skyUsage('parsed' in compile ? compile.parsed.tree : null) };
}

/** Compatibility also draws a radiance cube whose samplers read colours without conversion. */
export function holdSkySamplerViews(
  material: ShaderSkyProperties,
  options: ProjectShaderOptions,
  sampling: ProjectSampling,
  values: Readonly<Record<string, SamplerValue>>,
  tiled: readonly THREE.Texture[]
) {
  const compile = skyCompileOf(material.code, options);
  const declarations = 'parsed' in compile ? compile.parsed.tree.uniforms : [];
  const linear = {
    defaults: SAMPLER_DEFAULTS.sky!,
    sampling: defaultSamplers(sampling),
    usesLinearColors: true,
  };
  const contexts = [linear];
  if (rendererOf(options.renderingMethod ?? 'forward_plus') === 'gl_compatibility')
    contexts.push({ ...linear, usesLinearColors: false });
  return holdSamplerViews(declarations, values, tiled, contexts);
}

/** Null for a headless renderer, a lost context or a refused float target: the caller draws no sky. */
export function buildShaderSkyEnvironment(
  gl: THREE.WebGLRenderer,
  {
    sky,
    lights,
    asBackground,
    energy,
    textures = {},
    shaderOptions = NO_OPTIONS,
    sampling = GODOT_SAMPLING,
    fastFilterQuality,
    toneMapping = ENVIRONMENT_DEFAULT_TONE_MAPPING,
    globals,
  }: SkyEnvironmentInput
): SkyEnvironment | null {
  const { material } = sky;
  const parameters = globals && globalParametersOf(gl.getContext() as WebGL2RenderingContext, globals);
  const transpiled = (pass: SkyPass) =>
    keptIfBuiltIn(
      gl,
      material,
      transpiledShaderSky(material, { textures, shaderOptions, sampling, globals: parameters }, pass)
    );
  let background: ShaderSkyBackground | null = null;
  let octmap: SkyOctmapRadiance;
  let cube: CubeRadiance | null = null;
  const bake = cappedBake(sky);
  try {
    background = asBackground ? new ShaderSkyBackground(transpiled('background'), lights) : null;
    octmap = octmapRadianceOf(gl, transpiled('octmap'), bake, {
      lights,
      clock: canvasShaderTime(gl),
      energy,
      sampling,
      fastFilterQuality,
    });
    background?.readRadiance(octmap.radiance.layers);
  } catch (error) {
    return refused(error, background);
  }
  try {
    if (rendererOf(shaderOptions.renderingMethod ?? 'forward_plus') === 'gl_compatibility') {
      const cubemapSky = transpiledCubemapSky(material, {
        textures,
        shaderOptions,
        sampling,
        globals: parameters,
      });
      cube = new CubeRadiance(gl, cubemapSky, bake.radianceSize, toneMapping, lights, energy);
    }
  } catch (error) {
    octmap.radiance.dispose();
    return refused(error, background);
  }
  const { usage } = material;
  const isDirtiable =
    usage.time || usage.position || usage.light || changingTexturesOf(Object.values(textures)).length > 0;
  const environment = octmapSkyEnvironment(octmap.radiance, isDirtiable, {
    background,
    disposeBackground: () => background?.dispose(),
    setBackgroundLights: (next) => background?.setLights(next),
    setRadianceLights: (next) => octmap.setLights(next),
  });
  return cube ? withRadianceCube(environment, cube) : environment;
}

function keptIfBuiltIn(gl: THREE.WebGLRenderer, material: ShaderSkyText, sky: TranspiledSky): TranspiledSky {
  if (!isSkyMaterialShader(material.code)) return sky;
  for (const { mesh } of skyDraws(sky)) keepProgramsCompiled(gl, mesh.material);
  return sky;
}

function refused(error: unknown, background: ShaderSkyBackground | null): null {
  warn('[Sky] could not render the sky environment', error);
  background?.dispose();
  return null;
}

/** Sky texts kept compiled for each options: the Source pane makes a new text at each keystroke. */
const KEPT_SKY_COMPILES = 8;

/** Written only by `skyCompileOf`: one compile per text, for the usage, every bake and the node details. */
const skyCompiles = perObject(
  (_options: ProjectShaderOptions) => new LRUCache<SkyCompile>(KEPT_SKY_COMPILES)
);

/** The options of a caller that gives none: Forward+ and no decoders. */
const NO_OPTIONS: ProjectShaderOptions = { decoders: {} };

function skyCompileOf(code: string, options: ProjectShaderOptions): SkyCompile {
  const compiles = skyCompiles(options);
  const kept = compiles.get(code);
  if (kept) return kept;
  const compile = compileSky(code, options);
  compiles.set(code, compile);
  return compile;
}

/** What a sky's transpile reads of its input, with the global parameters bound for the renderer. */
interface SkyTranspileInput extends Required<
  Pick<SkyEnvironmentInput, 'textures' | 'shaderOptions' | 'sampling'>
> {
  readonly globals: GlobalParameters | undefined;
}

/** The default sky's compile, written once by the first sky that draws it. */
let defaultSky: SkyCompile | undefined;

/** The sky of `material` for `pass` with its parameters, or Godot's default sky for one it cannot draw. */
function transpiledShaderSky(
  material: ShaderSkyProperties,
  { textures, shaderOptions, sampling, globals }: SkyTranspileInput,
  pass: SkyPass
): TranspiledSky {
  const compile = skyCompileOf(material.code, shaderOptions);
  if (!('parsed' in compile)) {
    warnOnce(material, 'refused', `[Sky] ${unDrawnMessage(compile, 'sky', 'sky')}`);
    return transpiledDefaultSky(pass);
  }
  const sky = transpileParsedSky(compile.parsed, material.file, { sampling, pass, globals });
  setMaterialParameters(sky.parameters, material.parameters, textures);
  for (const draw of skyDraws(sky))
    (draw.mesh.material as BoundNodeMaterial).onTranslatorFault = (fault) =>
      warnOnce(
        material,
        'translator fault',
        `[Sky] The previewer failed to draw this sky shader: ${fault.message}`
      );
  return sky;
}

/** The cubemap pass of `material` with its parameters, or of Godot's default sky for one it cannot draw. */
function transpiledCubemapSky(
  material: ShaderSkyProperties,
  { textures, shaderOptions, sampling, globals }: SkyTranspileInput
): CubemapSky {
  const compile = skyCompileOf(material.code, shaderOptions);
  if (!('parsed' in compile)) return transpileCubemapSky(defaultSkyParse(), '');
  const sky = transpileCubemapSky(compile.parsed, material.file, { sampling, globals });
  setMaterialParameters(sky.parameters, material.parameters, textures);
  return sky;
}

function defaultSkyParse() {
  defaultSky ??= compileSky(GODOT_DEFAULT_SKY, NO_OPTIONS);
  if (!('parsed' in defaultSky)) throw new Error("expected Godot's default sky to compile");
  return defaultSky.parsed;
}

function transpiledDefaultSky(pass: SkyPass): TranspiledSky {
  return transpileParsedSky(defaultSkyParse(), '', { pass });
}

/** Godot's fog-only sky over a colour background, and the writer of the colour it fogs. */
export interface FogOnlySky {
  readonly background: ShaderSkyBackground;
  /** Sets the sRGB clear colour, which carries the background energy and the exposure. */
  setClearColor(color: Rgba): void;
}

/** `render_forward_clustered.cpp:1996-2014` and `sky.cpp:1492-1495`. */
export function buildFogOnlySky(): FogOnlySky {
  fogSky ??= compileSky(GODOT_FOG_SKY, NO_OPTIONS);
  if (!('parsed' in fogSky)) throw new Error("expected Godot's fog sky to compile");
  const sky = transpileParsedSky(fogSky.parsed, '');
  const clearColor = sky.parameters.get('clear_color')!;
  return {
    background: new ShaderSkyBackground(sky, []),
    setClearColor: (color) => clearColor.set(variant('COLOR', srgbToLinearColor(color))),
  };
}

let fogSky: SkyCompile | undefined;

/** Why the previewer draws Godot's default sky for `material`, or null when it draws the shader. */
export function shaderSkyRefusal(material: ShaderSkyText, options: ProjectShaderOptions): string | null {
  const compile = skyCompileOf(material.code, options);
  return 'parsed' in compile ? null : unDrawnMessage(compile, 'sky', 'sky');
}
