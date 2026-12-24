/**
 * Builds @textscene/three-godot-shaders once, then checks the bundle and installs the packed
 * tarball into a plain Node project beside three.js alone, as a consumer with no React does. The
 * project has no bundler and no `@textscene/source` condition, so a bundle that leans on either
 * fails here.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { declaredExports } from '@textscene/dev-kit';
import { installedVersion, packTarball, run, typeCheck } from '../../../scripts/packTarball.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageDir, '../..');
const bundleKey = 'dist/index.js';

/** What a three.js app needs from the shader module. Core's internals stay out. */
const PUBLIC_VALUE_EXPORTS = [
  'CANVAS_BINDINGS',
  'CANVAS_VARIANTS',
  'CLEAR_COLOR_SKY_SHADER',
  'CanvasLightsBlock',
  'CanvasSdf',
  'CanvasShadowAtlas',
  'CanvasTextureBinding',
  'ComputeDispatchError',
  'ComputeRunner',
  'ComputeSession',
  'DEFAULT_CANVAS_SHADER',
  'DEFAULT_STEP_LIMIT',
  'DEFAULT_TIME_ROLLOVER_SECONDS',
  'FOG_MATERIAL_SHADER',
  'FogVolumeShape',
  'GODOT_CANVAS_TEXTURE_STATE',
  'GODOT_SHADER_QUALITY',
  'GODOT_VERSION',
  'GlowBlendMode',
  'InstanceUniforms',
  'NINE_PATCH_AXIS_MODES',
  'ParticleProcess',
  'PostProcess',
  'ROOT_POSITIONAL_SHADOW_ATLAS',
  'SCENE_BINDINGS',
  'SHADOW_QUALITIES',
  'SKY_BINDINGS',
  'ShaderClock',
  'ShadingLanguageError',
  'ShadowQualityLevel',
  'SkyResolutionPasses',
  'StepLimitError',
  'ToneMapper',
  'TranslatorFault',
  'VIEWPORT_POSITIONAL_SHADOW_ATLAS',
  'VOLUMETRIC_FOG_DEFAULTS',
  'ViewportShadowAtlas',
  'VolumetricFogProcess',
  'Webgl2Compute',
  'attributesGeometry',
  'attributesObject',
  'attributesVariant',
  'bakeSkyRadiance',
  'baseMaterialSurface',
  'beforeEachDraw',
  'bindCanvasLightsEachDraw',
  'bindRadiance',
  'bindSdfTexture',
  'castGodotShadows',
  'compileCompute',
  'compileComputeStage',
  'createBackBuffers',
  'createDepthPrepass',
  'declarePositionalShadow',
  'declareSunShadow',
  'defaultGlobalShaderUniforms',
  'directionalLightRow',
  'directionalShadowAtlasColour',
  'directionalShadowAtlasDepth',
  'directionalShadowOf',
  'dispatchCompute',
  'disposeParticles',
  'disposeSky',
  'disposeSpatial',
  'emulatedPointGeometry',
  'environmentToneMap',
  'fitGodotShadows',
  'followWithAddedPasses',
  'glVaryingSlots',
  'hasDirectionalSoftShadowAngle',
  'installGodotShading',
  'itemLightBitsIn',
  'lightShadowRow',
  'meshConstants',
  'ninePatchInstanceData',
  'occluderGeometry',
  'pairedLightsOf',
  'pointLightRow',
  'polygonCommand',
  'polygonConstants',
  'positionalShadowAtlasColour',
  'positionalShadowAtlasDepth',
  'positionalShadowOf',
  'primitiveBatchGeometry',
  'primitiveBatchObject',
  'primitiveCommand',
  'primitiveDraw',
  'primitiveInstanceData',
  'primitiveObject',
  'quadBatchGeometry',
  'rectInstanceData',
  'renderInGodotRows',
  'sceneOfDraw',
  'sdfShape',
  'setInstanceUniforms',
  'setStoredDepthRead',
  'sizeDirectionalShadowAtlas',
  'skyMaterialShader',
  'specialiseCanvasDraw',
  'specialiseSpatial',
  'startComputeWorker',
  'textToVariant',
  'textureRectRegion',
  'transpileCanvasItem',
  'transpileFog',
  'transpileParticles',
  'transpileShadingLanguage',
  'transpileSky',
  'transpileSpatial',
  'triangleArrayCommand',
  'volumetricFogDetailSpread',
  'withGodotAttributes',
  'withSurfaceStarts',
  'writeCanvasBindings',
  'writeDrawLights',
  'writeSkyBindings',
  'writeSpatialBindings',
];
const PUBLIC_TYPE_EXPORTS = [
  'AttributesConstants',
  'BackBufferOptions',
  'BackBufferTextures',
  'BackBuffers',
  'BakedSkyRadiance',
  'BaseMaterialSurface',
  'CanvasDraw',
  'CanvasFrame',
  'CanvasItemDraw',
  'CanvasItemOptions',
  'CanvasLightRow',
  'CanvasLightsFrame',
  'CanvasMeshPlacement',
  'CanvasNinePatchCommand',
  'CanvasPrimitive',
  'CanvasPrimitiveCommand',
  'CanvasRectCommand',
  'CanvasSpecialisation',
  'CanvasTextureFilter',
  'CanvasTextureRepeat',
  'CanvasTextureState',
  'CanvasVariant',
  'CanvasVertexArrays',
  'ColorCorrection',
  'ComputeAccess',
  'ComputeBinding',
  'ComputeCompilation',
  'ComputeDiagnostic',
  'ComputeDispatch',
  'ComputeGpu',
  'ComputeImage',
  'ComputeOutcome',
  'ComputePath',
  'ComputeProgram',
  'ComputeRefusalKind',
  'ComputeResource',
  'ComputeResourceKind',
  'ComputeResult',
  'ComputeRevision',
  'ComputeRunOptions',
  'ComputeRunnerOptions',
  'ComputeSource',
  'ComputeStageSource',
  'ComputeTraceEntry',
  'ComputeTraceTarget',
  'ComputeWorker',
  'CreateComputeWorker',
  'DepthPrepass',
  'DepthPrepassOptions',
  'DirectionalLight',
  'DirectionalLightPlacement',
  'DirectionalShadowLight',
  'DirectionalShadowProperties',
  'DrawnScene',
  'EnvironmentFog',
  'EnvironmentToneMap',
  'FogOptions',
  'FogVolume',
  'GlobalParameterValue',
  'GlobalParameters',
  'GlobalShaderParameterType',
  'GlobalShaderUniforms',
  'GodotPrimitive',
  'GodotShading',
  'GodotShadingOptions',
  'HeldLights',
  'ItemLightBits',
  'Light2DValues',
  'LightShadow',
  'LightShadowRow',
  'LightsFrameOf',
  'LiveTexture',
  'MaterialClass',
  'NinePatchAxisMode',
  'NodeOutput',
  'PairedLights',
  'PairedObject',
  'ParticleFrame',
  'ParticleLayout',
  'ParticlePush',
  'ParticlesOptions',
  'PointDraw',
  'PointLightPlacement',
  'PositionalLight',
  'PositionalShadowAtlasSettings',
  'PositionalShadowLight',
  'PositionalShadowProperties',
  'PostProcessAutoExposure',
  'PostProcessDof',
  'PostProcessGlow',
  'PostProcessSettings',
  'RadianceLayers',
  'RendererShaderOptions',
  'RenderingMethod',
  'RoughnessLimiter',
  'SamplerSettings',
  'SceneShading',
  'SceneSky',
  'SdfOccluder',
  'SdfSettings',
  'SdfShape',
  'ShaderInclude',
  'ShaderOptions',
  'ShaderQuality',
  'ShaderSource',
  'ShadowAtlasRead',
  'ShadowOccluder',
  'ShadowQuality',
  'SkyDraw',
  'SkyFog',
  'SkyLight',
  'SkyMaterialProperties',
  'SkyMaterialShader',
  'SkyOptions',
  'SkyRadianceOptions',
  'SkyScene',
  'SkyVolumetricFog',
  'SpatialDraw',
  'SpatialOptions',
  'SpatialScene',
  'SpecialisedRender',
  'SpecializationConstant',
  'SpecializationValue',
  'TargetViewport',
  'TexelSize',
  'TranspileOptions',
  'TranspiledCanvasItem',
  'TranspiledFog',
  'TranspiledFunction',
  'TranspiledParticles',
  'TranspiledShader',
  'TranspiledSky',
  'TranspiledSpatial',
  'TranspiledUniform',
  'UniformHint',
  'UniformNode',
  'UniformScope',
  'Variant',
  'VolumetricFogEnvironment',
  'VolumetricFogFrame',
  'VolumetricFogProjectSettings',
];

/** The entry's value names, and the handler it gives a renderer with no GL context. */
const CONSUMER_SCRIPT = `
import * as entry from '@textscene/three-godot-shaders';
let handler = null;
const ownPass = () => {};
const shadowMap = { render: ownPass };
entry.installGodotShading({ setNodesHandler: (given) => { handler = given; }, setOpaqueSort: () => {}, setTransparentSort: () => {}, render: () => {}, renderBufferDirect: () => {}, state: { setMaterial: () => {} }, debug: {}, shadowMap, renderLists: { get: () => {} }, getContext: () => ({ MAX_UNIFORM_BLOCK_SIZE: 0x8a30, getParameter: () => 16_384 }) });
console.log(JSON.stringify({ exports: Object.keys(entry).sort(), handler: handler?.constructor.name, wrapsShadowPass: shadowMap.render !== ownPass }));
`;

const CONSUMER_TYPES = `
import type { WebGLRenderer } from 'three';
import { installGodotShading, type GodotShading, type NodeOutput } from '@textscene/three-godot-shaders';
export function install(renderer: WebGLRenderer, output: NodeOutput): GodotShading {
  return installGodotShading(renderer, { output, renderingMethod: 'gl_compatibility' });
}
`;

/** three.js alone at run time. Its types are for the type check, as a TypeScript consumer has them. */
const CONSUMER_MANIFEST = {
  name: 'consumer',
  type: 'module',
  dependencies: { three: installedVersion('three', 'apps/textscene-three-godot-shaders') },
  devDependencies: {
    '@types/three': installedVersion('@types/three', 'apps/textscene-three-godot-shaders'),
  },
};

const CONSUMER_TSCONFIG = {
  compilerOptions: {
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    target: 'ES2022',
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    types: [],
  },
  files: ['types.mts'],
};

type Metafile = {
  inputs: Record<string, unknown>;
  outputs: Record<string, { imports: { path: string }[] }>;
};

let metafile: Metafile;
let consumerDir: string;
let consumerRun: { exports: string[]; handler: string; wrapsShadowPass: boolean };

beforeAll(() => {
  run('pnpm', ['--filter', '@textscene/three-godot-shaders', 'build'], repoRoot);
  metafile = JSON.parse(readFileSync(join(packageDir, 'dist', 'index.meta.json'), 'utf8'));
  const tarballDir = mkdtempSync(join(tmpdir(), 'shaders-tarball-'));
  const tarballPath = packTarball(packageDir, tarballDir);
  consumerDir = mkdtempSync(join(tmpdir(), 'shaders-consumer-'));
  writeFileSync(join(consumerDir, 'package.json'), JSON.stringify(CONSUMER_MANIFEST));
  run('npm', ['install', '--no-audit', '--no-fund', tarballPath], consumerDir);
  writeFileSync(join(consumerDir, 'use.mjs'), CONSUMER_SCRIPT);
  writeFileSync(join(consumerDir, 'types.mts'), CONSUMER_TYPES);
  writeFileSync(join(consumerDir, 'tsconfig.json'), JSON.stringify(CONSUMER_TSCONFIG));
  consumerRun = JSON.parse(run('node', ['use.mjs'], consumerDir));
  rmSync(tarballDir, { recursive: true });
}, 180_000);

afterAll(() => {
  if (consumerDir) rmSync(consumerDir, { recursive: true });
});

describe('@textscene/three-godot-shaders bundle', () => {
  it('exports exactly the public types, beside the values', () => {
    expect(declaredExports(join(packageDir, 'dist', 'index.d.ts'))).toEqual(
      [...PUBLIC_VALUE_EXPORTS, ...PUBLIC_TYPE_EXPORTS].sort()
    );
  });

  it('imports three.js and nothing else from the consumer', () => {
    const imports = metafile.outputs[bundleKey]!.imports.map(({ path }) => path);
    expect(imports.filter((path) => !/^three(\/|$)/.test(path))).toEqual([]);
  });

  // Stricter than findForbiddenHostInputs: the package has no dependency, so no installed module
  // of any kind belongs in the bundle.
  it('holds no installed module, since three.js comes from the consumer', () => {
    expect(Object.keys(metafile.inputs).filter((input) => input.includes('node_modules'))).toEqual([]);
  });
});

describe('@textscene/three-godot-shaders tarball beside three.js alone', () => {
  it('imports the entry, which exports exactly the public values', () => {
    expect(consumerRun.exports).toEqual(PUBLIC_VALUE_EXPORTS);
  });

  it('installs a nodes handler', () => {
    expect(consumerRun.handler).toBe('WebGLNodesHandler');
  });

  it('wraps the renderer’s shadow pass, which draws Godot’s shadow atlases', () => {
    expect(consumerRun.wrapsShadowPass).toBe(true);
  });

  it('ships the licence and the notices, and no metafile', () => {
    const installed = join(consumerDir, 'node_modules', '@textscene', 'three-godot-shaders');
    expect(existsSync(join(installed, 'LICENSE'))).toBe(true);
    const notices = readFileSync(join(installed, 'THIRD-PARTY-NOTICES.md'), 'utf8');
    expect(notices).toContain('## Godot shader templates');
    expect(notices).toContain('NVIDIA FXAA 3.11 by TIMOTHY LOTTES');
    expect(existsSync(join(installed, 'dist', 'index.meta.json'))).toBe(false);
  });

  it('ships declarations that type-check without @textscene/core', () => {
    expect(() => typeCheck(consumerDir)).not.toThrow();
  });
});
