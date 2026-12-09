/**
 * Every shader patch on three's real programs: the global patches install without a warning, and
 * every program injection finds each of its anchors exactly once in the programs it serves. The
 * list of injections is the list a port of Godot's scene shader would replace.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { resolve } from 'node:path';
import { repoRoot } from '../../parser/testing/parserKit';
import { installShaderPatches } from './installShaderPatches';
import { installedShaderChunks, snapshotShaderGlobals } from '../testing/shaderPatches';
import {
  isCommentLine,
  isProductionSource,
  RENDERER_ROOT,
  repoPath,
  walkSources,
} from '../testing/sourceScan';
import { MATERIAL_OF_PROGRAM, programShader, type ProgramName } from '../testing/patchedFragment';
import { mipmappedTexture } from '../testing/mipmapBiasUniform';
import type { ProgramInjection, ProgramShader } from '../materialProgramInputs';
import { GODOT_ALPHA_ANTIALIASING } from '../materials/godotAlphaAntialiasing';
import { GODOT_ALPHA_HASH } from '../materials/godotAlphaHash';
import { GODOT_AMBIENT_OCCLUSION } from '../materials/godotAmbientOcclusion';
import { GODOT_METALLIC_ROUGHNESS_CHANNELS } from '../materials/godotMetallicRoughnessChannels';
import { mipmapBiasInjection, viewportSamplersUserData } from '../materials/godotMipmapBias';
import { parallaxInjection, unshadedParallaxInjection } from '../materials/godotParallax';
import { GODOT_SUBSURFACE_SCATTERING } from '../subsurfaceScattering/scatteringMaterial';
import { withPointDraw, type ListedPlacement } from '../materials/godotPoint';
import { withParticleDraw } from '../materials/godotParticlesProgram';
import { SRGB_VERTEX_COLOR } from '../materials/godotVertexColor';
import { growInjectionOf } from '../materials/godotGrow';
import { parseStandardMaterial3DScalars } from '../../resources/materials/standardmaterial3d/scalars.testkit';
import { BillboardMode } from '../../godot/rendering/materials/billboardMode';
import { triplanarInjection, triplanarUserData } from '../materials/godotTriplanar';
import { worldTriplanarRecord } from '../testing/triplanarRecord';
import { emissionTextureAddInjection } from '../materials/emissionTextureAdd';
import { pixelDitherFade } from '../materials/godotPixelDitherFade';
import { billboardInjections } from '../surfaceBillboard';
import { surfaceAlphaProps } from '../materials/surfaceAlphaPatch';
import { surfaceDepthMaterial } from '../materials/surfaceDepthMaterial';
import {
  AtlasDepthMaterial,
  FlattenedAtlasDepthMaterial,
  ParaboloidDepthMaterial,
  SunAtlasDepthMaterial,
} from '../positionalShadow/atlasDepthMaterials';
import { createClipMasking } from '../canvasGroup/clipMask';
import { RECTANGULAR_LINES } from '../canvasMesh/rectangularLineDraw';
import { canvasItemLightingProps } from '../lighting2d/canvasItemLighting';
import { LIGHTMAP_PROGRAM } from '../lightmap/lightmapProgram';
import { TILE_TEXTURE_PADDING } from '../tileTexturePadding';
import { TILE_NORMAL_ORIENTATION } from '../tileNormalOrientation';
import { UNSHADED_ROUGHNESS } from '../screenSpaceEffects/unshadedRoughness';
import { HEIGHTMAP_DEFAULTS } from '../../resources/materials/standardmaterial3d/types';
import { GODOT_FOG_PARS_CHUNK } from '../fog/fogChunks';
import { INSTANCE_LAYERS_CHUNK } from '../instanceLayers/instanceLayersChunk';
import { SCENE_ROWS_CHUNK } from '../sceneRows/sceneRowsChunk';
import { lightUniforms, normalMappedUniforms } from '../lighting2d/testing/lightUniforms';
import { normalMappedLightingProps } from '../lighting2d/normalMappedLighting';

const NO_SHADER = (): ProgramShader => ({ vertexShader: '', fragmentShader: '', uniforms: {} });

interface InjectionCase {
  /** The module that defines the injection, relative to `r3f/`. */
  readonly module: string;
  readonly name: string;
  /** The programs it serves: each must hold every anchor exactly once. */
  readonly programs: readonly ProgramName[];
  /** Compiles the injection into `shader`, as the material of `program` does. */
  readonly compile: (program: ProgramName, shader: ProgramShader) => void;
  /**
   * An injection that leaves a program without a match as it is: the antialiasing needs both its
   * chunks, and the mipmap bias rewrites each sample it finds. An empty program is no error for it.
   */
  readonly acceptsUnmatchedProgram?: true;
}

function injected(
  module: string,
  name: string,
  programs: readonly ProgramName[],
  build: () => ProgramInjection | undefined,
  options: { acceptsUnmatchedProgram?: true } = {}
): InjectionCase {
  return {
    module,
    name,
    programs,
    ...options,
    compile: (program, shader) => {
      const injection = build();
      if (!injection) throw new Error(`expected the ${name} case to build an injection`);
      injection.onBeforeCompile.call(MATERIAL_OF_PROGRAM[program](), shader);
    },
  };
}

function compiledBy(
  module: string,
  name: string,
  programs: readonly ProgramName[],
  build: (program: ProgramName) => THREE.Material
): InjectionCase {
  return {
    module,
    name,
    programs,
    compile: (program, shader) => {
      build(program).onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, undefined as never);
    },
  };
}

const LIT: readonly ProgramName[] = ['standard', 'physical'];
const COLOUR: readonly ProgramName[] = ['basic', 'standard', 'physical'];
const DEPTH_PROGRAMS: readonly ProgramName[] = ['depth', 'distance'];
const SURFACE_AND_DEPTH: readonly ProgramName[] = [...COLOUR, ...DEPTH_PROGRAMS];

type DepthBase = THREE.MeshDepthMaterial | THREE.MeshDistanceMaterial;

const SOME_SURFACE_ALPHA = { readsAlbedoAlpha: false, opaqueAfterCut: false };
const TRANSPARENT = { transparent: true };

const pointBag = (samplesAlbedoAtPointCoord: boolean, placement: ListedPlacement = 'mesh') =>
  withPointDraw(
    { materialClass: 'standard', props: { map: new THREE.Texture() } },
    { pixels: 4, samplesAlbedoAtPointCoord, placement }
  ).injection;

/** A PARTICLES billboard that keeps the scale, which reaches every chunk the billboard edits. */
const KEPT_PARTICLES = { mode: BillboardMode.BILLBOARD_PARTICLES, keepScale: true };

/** A flipbook particle draw, which reaches every chunk the injection edits. */
const particleBag = () =>
  withParticleDraw(
    { materialClass: 'standard', props: { map: new THREE.Texture() } },
    {
      billboard: { mode: BillboardMode.BILLBOARD_PARTICLES, keepScale: true },
      anim: { hFrames: 2, vFrames: 2, loop: true },
    }
  );

const surfaceWith = (userData: Record<string, unknown>): THREE.Material => {
  const surface = new THREE.MeshStandardMaterial();
  surface.userData = userData;
  return surface;
};

const INJECTIONS: readonly InjectionCase[] = [
  injected('materials/godotAlphaHash.ts', 'alpha hash', SURFACE_AND_DEPTH, () => GODOT_ALPHA_HASH),
  injected(
    'materials/godotAlphaAntialiasing.ts',
    'alpha antialiasing',
    SURFACE_AND_DEPTH,
    () => GODOT_ALPHA_ANTIALIASING,
    { acceptsUnmatchedProgram: true }
  ),
  injected('materials/godotAmbientOcclusion.ts', 'ambient occlusion', LIT, () => GODOT_AMBIENT_OCCLUSION),
  injected(
    'materials/godotMetallicRoughnessChannels.ts',
    'metallic and roughness channels',
    LIT,
    () => GODOT_METALLIC_ROUGHNESS_CHANNELS
  ),
  injected(
    'materials/godotMipmapBias.ts',
    'mipmap bias',
    SURFACE_AND_DEPTH,
    () => mipmapBiasInjection({ userData: viewportSamplersUserData(), map: mipmappedTexture() }),
    { acceptsUnmatchedProgram: true }
  ),
  injected('materials/godotParallax.ts', 'parallax', LIT, () => parallaxInjection(HEIGHTMAP_DEFAULTS)),
  injected(
    'subsurfaceScattering/scatteringMaterial.ts',
    'subsurface scattering',
    LIT,
    () => GODOT_SUBSURFACE_SCATTERING
  ),
  injected('materials/godotParallax.ts', 'unshaded parallax', ['basic'], () =>
    unshadedParallaxInjection(HEIGHTMAP_DEFAULTS)
  ),
  injected(
    'screenSpaceEffects/unshadedRoughness.ts',
    'unshaded roughness',
    ['basic'],
    () => UNSHADED_ROUGHNESS
  ),
  injected('materials/godotPoint.ts', 'point size', COLOUR, () => pointBag(false)),
  injected('materials/godotPoint.ts', 'point coordinate albedo', COLOUR, () => pointBag(true)),
  injected(
    'materials/godotParticlesProgram.ts',
    'particle draw',
    SURFACE_AND_DEPTH,
    () => particleBag().injection
  ),
  injected('materials/godotVertexColor.ts', 'sRGB vertex colour', COLOUR, () => SRGB_VERTEX_COLOR),
  injected('materials/godotGrow.ts', 'grow', COLOUR, () =>
    growInjectionOf(parseStandardMaterial3DScalars({ grow: 'true', grow_amount: '0.03' }))
  ),
  injected('materials/godotPoint.ts', 'points at instances', COLOUR, () => pointBag(false, 'instances')),
  injected('surfaceBillboard.ts', 'billboard', COLOUR, () => billboardInjections(KEPT_PARTICLES)?.colour),
  injected(
    'surfaceBillboard.ts',
    'instance billboard pose',
    SURFACE_AND_DEPTH,
    () => billboardInjections(KEPT_PARTICLES)?.depth
  ),
  injected('materials/godotTriplanar.ts', 'triplanar mapping', SURFACE_AND_DEPTH, () =>
    triplanarInjection({ userData: triplanarUserData(worldTriplanarRecord()) })
  ),
  injected('materials/godotPixelDitherFade.ts', 'pixel dither fade', ['basic'], () =>
    pixelDitherFade(0.2, 0.6)
  ),
  injected('materials/emissionTextureAdd.ts', 'emission texture add', LIT, () =>
    emissionTextureAddInjection(1)
  ),
  injected(
    'materials/surfaceAlphaPatch.ts',
    'albedo alpha unread',
    COLOUR,
    () => surfaceAlphaProps(SOME_SURFACE_ALPHA, TRANSPARENT).injection
  ),
  injected(
    'materials/surfaceAlphaPatch.ts',
    'opaque after cut',
    COLOUR,
    () =>
      surfaceAlphaProps(
        { ...SOME_SURFACE_ALPHA, opaqueAfterCut: true },
        { ...TRANSPARENT, blending: THREE.AdditiveBlending }
      ).injection
  ),
  compiledBy('materials/surfaceDepthMaterial.ts', 'surface depth', DEPTH_PROGRAMS, (program) =>
    surfaceDepthMaterial(surfaceWith({}), MATERIAL_OF_PROGRAM[program]() as DepthBase)
  ),
  compiledBy(
    'positionalShadow/atlasDepthMaterials.ts',
    'atlas depth',
    ['depth'],
    () => new AtlasDepthMaterial()
  ),
  compiledBy(
    'positionalShadow/atlasDepthMaterials.ts',
    'flattened depth',
    ['depth'],
    () => new FlattenedAtlasDepthMaterial()
  ),
  compiledBy(
    'positionalShadow/atlasDepthMaterials.ts',
    'caster bias',
    ['depth'],
    () => new SunAtlasDepthMaterial()
  ),
  compiledBy(
    'positionalShadow/atlasDepthMaterials.ts',
    'paraboloid depth',
    ['depth'],
    () => new ParaboloidDepthMaterial()
  ),
  injected(
    'lighting2d/canvasItemLighting.ts',
    'canvas item lighting',
    ['basic'],
    () => canvasItemLightingProps(lightUniforms(), false).injection
  ),
  injected(
    'lighting2d/normalMappedLighting.ts',
    'normal-mapped canvas item lighting',
    ['basic'],
    () => normalMappedLightingProps(normalMappedUniforms(), 1, false).injection
  ),
  injected(
    'canvasGroup/clipMask.ts',
    'clip children mask',
    ['basic'],
    () => createClipMasking().maskOf('clipOnly', new THREE.Texture()).injection
  ),
  injected('canvasMesh/rectangularLineDraw.ts', 'rectangular lines', ['basic'], () => RECTANGULAR_LINES),
  injected('lightmap/lightmapProgram.ts', 'lightmap read', LIT, () => LIGHTMAP_PROGRAM),
  injected('tileTexturePadding.ts', 'tile texture padding', COLOUR, () => TILE_TEXTURE_PADDING),
  injected('tileNormalOrientation.ts', 'tile normal orientation', COLOUR, () => TILE_NORMAL_ORIENTATION),
];

/** The program as `injection` leaves it. It throws when an anchor is missing or occurs twice. */
function compiled(injection: InjectionCase, program: ProgramName): ProgramShader {
  const shader = programShader(program);
  injection.compile(program, shader);
  return shader;
}

/** The chunks three ships, before any patch is installed. */
const THREE_CHUNK_NAMES = new Set(Object.keys(THREE.ShaderChunk));

/** The chunks the patches add. A chunk three later ships under the same name would be overwritten silently. */
const ADDED_CHUNKS = [INSTANCE_LAYERS_CHUNK, SCENE_ROWS_CHUNK, 'godot_decal_pars', GODOT_FOG_PARS_CHUNK];

let restoreGlobals: () => void;

beforeAll(() => {
  restoreGlobals = snapshotShaderGlobals();
  installShaderPatches();
});

afterAll(() => restoreGlobals());

describe('the global shader patches', () => {
  it('install on three without a warning', () => {
    expect(() => installedShaderChunks()).not.toThrow();
  });
});

describe.each(INJECTIONS)('the $name injection', (injection) => {
  it.each(injection.programs)('finds each of its anchors once in three’s %s program', (program) => {
    const original = programShader(program);
    const patched = compiled(injection, program);
    expect([patched.vertexShader, patched.fragmentShader]).not.toEqual([
      original.vertexShader,
      original.fragmentShader,
    ]);
  });

  it.skipIf(injection.acceptsUnmatchedProgram)(
    'throws for a program that holds none of its anchors (error case)',
    () => {
      const shader = NO_SHADER();
      expect(() => injection.compile(injection.programs[0]!, shader)).toThrow(
        /expected .* to hold ".*" once/s
      );
    }
  );
});

describe('the chunks the patches add', () => {
  it.each(ADDED_CHUNKS)('does not exist in three: %s', (name) => {
    expect(THREE_CHUNK_NAMES.has(name)).toBe(false);
  });

  it('are all named in the list', () => {
    const added = Object.keys(installedShaderChunks()).filter((name) => !THREE_CHUNK_NAMES.has(name));
    expect(added).toEqual(ADDED_CHUNKS);
  });
});

describe('the list of injections', () => {
  /** A line that defines an `onBeforeCompile`: a method, a property or an assignment, not prose. */
  const DEFINES_INJECTION = /^\s*(?:[\w.]+\.)?onBeforeCompile\s*(?:[(:=]|\s*=)/;

  /** `defining` only prepends a `#define`: it holds no anchor to miss. */
  const WITHOUT_ANCHORS = new Set(['materialProgramInputs.ts']);

  /** How many times each module defines an `onBeforeCompile`, by module relative to `r3f/`. */
  function definitionsPerModule(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { file, source } of walkSources([resolve(repoRoot(), RENDERER_ROOT)], isProductionSource)) {
      const module = repoPath(file).slice(RENDERER_ROOT.length);
      const definitions = source
        .split('\n')
        .filter((line) => !isCommentLine(line) && DEFINES_INJECTION.test(line)).length;
      if (definitions > 0 && !WITHOUT_ANCHORS.has(module)) counts.set(module, definitions);
    }
    return counts;
  }

  function casesPerModule(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { module } of INJECTIONS) counts.set(module, (counts.get(module) ?? 0) + 1);
    return counts;
  }

  it('holds one case for each injection a module defines', () => {
    expect(casesPerModule()).toEqual(definitionsPerModule());
  });
});
