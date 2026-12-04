import * as THREE from 'three';
import { warn } from '@textscene/utils/logger';
import { warnOnce } from '../../utils/warnOnce';
import {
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
import { GODOT_SAMPLING } from '../../shaders/uniforms/samplerState';
import { setMaterialParameters } from '../../shaders/uniforms/materialParameters';
import type { BoundNodeMaterial } from '../../shaders/uniforms/boundMaterial';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import { ShaderSkyBackground } from '../../r3f/sky/shaderSkyBackground';
import { octmapRadianceOf, type SkyOctmapRadiance } from '../../shaders/sky/radiance/bakeSkyRadiance';
import { cappedBake } from '../../shaders/sky/radiance/radianceBake';
import { octmapSkyEnvironment } from './octmapSkyEnvironment';
import { CubeRadiance, withRadianceCube } from './cubeRadiance';
import { transpileCubemapSky, type CubemapSky } from '../../shaders/sky/cubemapSky';
import { rendererOf } from '../../shaders/preprocessor/renderingMethod';
import { skyUsage } from '../../shaders/sky/skyUsage';
import { GODOT_DEFAULT_SKY } from '../../godot/rendering/environment/skyShader';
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
    transpiledShaderSky(material, { textures, shaderOptions, sampling, globals: parameters }, pass);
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
  const environment = octmapSkyEnvironment(octmap.radiance, usage.time || usage.position || usage.light, {
    background,
    disposeBackground: () => background?.dispose(),
    setLights: (next) => {
      background?.setLights(next);
      octmap.setLights(next);
    },
  });
  return cube ? withRadianceCube(environment, cube) : environment;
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

/** Why the previewer draws Godot's default sky for `material`, or null when it draws the shader. */
export function shaderSkyRefusal(material: ShaderSkyText, options: ProjectShaderOptions): string | null {
  const compile = skyCompileOf(material.code, options);
  return 'parsed' in compile ? null : unDrawnMessage(compile, 'sky', 'sky');
}
