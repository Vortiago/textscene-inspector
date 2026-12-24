import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { variant } from '../../../godot/variant/value/variant.js';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { GlobalShaderUniforms } from '../../uniforms/globalShaderUniforms.js';
import { MIN_UNIFORM_BLOCKS, uniformBlocksOf } from '../../template/programLimits.testkit.js';
import { Specialisation } from '../../template/specialisation.js';
import type { DirectionalLight, DirectionalShadow } from '../directionalLights.js';
import { FogMode } from '../../../godot/rendering/environment/depthFog.js';
import type { EnvironmentFog } from '../../pipeline/environmentFog.js';
import type { SceneSky } from '../sceneSky.js';
import { specialiseSpatial } from '../spatialBindings.js';
import { transpileSpatial } from '../transpileSpatial.js';
import {
  BlendMode,
  GODOT_BLEND_ATTACHMENTS,
  type GodotBlendFactor,
} from '../../../godot/rendering/materials/blendMode.js';
import { addedPassFold, firstPassDefines } from './directionalPasses.js';
import { SHADOW_QUALITIES, ShadowQualityLevel } from '../../../godot/rendering/lights/softShadowKernel.js';
import { GODOT_SHADER_QUALITY } from '../packedSpecialisation.js';

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

const SHADOW: DirectionalShadow = {
  opacity: 1,
  softShadowScale: 1,
  softShadowAngle: 0,
  blendSplits: false,
  fade: { from: 80, to: 100 },
  splitEnds: [10, 25, 25, 25],
  depthBiases: [0, 0, 0, 0],
  normalBiases: [0, 0, 0, 0],
  transmittanceBiases: [0, 0, 0, 0],
  rangeBegins: [0, 0, 0, 0],
  zRanges: [1, 1, 1, 1],
  splitMatrix: () => new THREE.Matrix4(),
};

const SHADOWED_SUN: DirectionalLight = {
  direction: new THREE.Vector3(0, 1, 0),
  energy: 1,
  color: new THREE.Color(1, 1, 1),
  specular: 0.5,
  size: 0,
  cullMask: 0xfffff,
  bakeMode: 2,
  volumetricFogEnergy: 1,
  shadow: SHADOW,
};

const NO_SUN = { drawsDirectionalSoftShadows: false, directionalLights: [], holdsReflectionProbes: false };

const firstPass = (flags: number, filter = 0) =>
  new Map([
    ['directional_pass_0', new Specialisation('uint', flags)],
    ['directional_shadow_filter', new Specialisation('uint', filter)],
  ]);

const compatibility = (source = LIT) => transpileSpatial(source, { renderingMethod: 'gl_compatibility' });

/** The fragment shader of a lit material keyed for a render of `suns` at a directional quality. */
function fragmentUnder(
  suns: readonly DirectionalLight[],
  directionalShadows = GODOT_SHADER_QUALITY.directionalShadows
): string {
  const spatial = compatibility();
  specialiseSpatial(spatial, {
    ...NO_SUN,
    directionalLights: suns,
    quality: { ...GODOT_SHADER_QUALITY, directionalShadows },
  });
  return generatedMaterialProgram(spatial.material).fragment;
}

/** The definitions of `light_compute` in `fragment`: each light pass emits its own. */
const lightComputes = (fragment: string) => fragment.match(/_results sl\d+_light_compute \(/g)?.length ?? 0;

/** The float32 weights of 13 and 5 taps, which only `SHADOW_MODE_PCF_13` and `SHADOW_MODE_PCF_5` write. */
const filtersOf = (fragment: string) =>
  [/0\.0769230797/g, /0\.2000000029/g].map((weight) => fragment.match(weight)?.length ?? 0);

describe('firstPassDefines', () => {
  it("defines the first pass's flags and the suns' soft shadow filter", () => {
    expect(firstPassDefines(firstPass(1 | 2, 16), false)).toBe(
      '#define USE_ADDITIVE_LIGHTING\n#define LIGHT_USE_PSSM2\n#define SHADOW_MODE_PCF_5\n'
    );
  });

  it('defines nothing with no shadowed sun', () => {
    expect(firstPassDefines(firstPass(0), false)).toBe('');
  });

  it('defines nothing for an unshaded shader, which takes no light pass', () => {
    expect(firstPassDefines(firstPass(1), true)).toBe('');
  });
});

describe("a gl_compatibility material's light passes", () => {
  it('lights the first shadowed sun in the base pass, with no pass of its own', () => {
    expect(lightComputes(fragmentUnder([SHADOWED_SUN]))).toBe(1);
  });

  it('adds a second shadowed sun in a pass of its own, in the same draw', () => {
    expect(lightComputes(fragmentUnder([SHADOWED_SUN, SHADOWED_SUN]))).toBe(2);
  });

  it.each([
    [ShadowQualityLevel.HARD, ''],
    [ShadowQualityLevel.SOFT_VERY_LOW, ''],
    [ShadowQualityLevel.SOFT_LOW, '#define SHADOW_MODE_PCF_5\n'],
    [ShadowQualityLevel.SOFT_MEDIUM, '#define SHADOW_MODE_PCF_5\n'],
    [ShadowQualityLevel.SOFT_HIGH, '#define SHADOW_MODE_PCF_13\n'],
    [ShadowQualityLevel.SOFT_ULTRA, '#define SHADOW_MODE_PCF_13\n'],
  ])("filters the suns' shadows of directional quality %i with %j", (level, filter) => {
    const spatial = compatibility();
    specialiseSpatial(spatial, {
      ...NO_SUN,
      directionalLights: [SHADOWED_SUN],
      quality: { ...GODOT_SHADER_QUALITY, directionalShadows: SHADOW_QUALITIES[level]! },
    });
    expect(firstPassDefines(spatial.specialisations, false)).toBe(
      `#define USE_ADDITIVE_LIGHTING\n#define LIGHT_USE_PSSM2\n${filter}`
    );
  });

  it.each([
    [ShadowQualityLevel.HARD, [0, 0]],
    [ShadowQualityLevel.SOFT_VERY_LOW, [0, 0]],
    [ShadowQualityLevel.SOFT_LOW, [0, 2]],
    [ShadowQualityLevel.SOFT_MEDIUM, [0, 2]],
    [ShadowQualityLevel.SOFT_HIGH, [2, 0]],
    [ShadowQualityLevel.SOFT_ULTRA, [2, 0]],
  ])(
    "filters a later sun's pass at directional quality %i as the first: 13-tap and 5-tap filters %j",
    (level, filters) => {
      expect(filtersOf(fragmentUnder([SHADOWED_SUN, SHADOWED_SUN], SHADOW_QUALITIES[level]))).toEqual(
        filters
      );
    }
  );

  it('names each struct of the two passes once, as GLSL refuses a struct defined twice', () => {
    const structs = fragmentUnder([SHADOWED_SUN, SHADOWED_SUN]).match(/^struct \w+/gm) ?? [];
    expect(new Set(structs).size).toBe(structs.length);
  });
});

const FOG = {
  lightColor: new THREE.Color(1, 1, 1),
  lightEnergy: 1,
  mode: FogMode.EXPONENTIAL,
  density: 0.01,
  height: 0,
  heightDensity: 0,
  depthCurve: 1,
  depthBegin: 10,
  depthEnd: 100,
  sunScatter: 0,
  skyAffect: 1,
  aerialPerspective: 0,
} satisfies EnvironmentFog;

describe("a gl_compatibility material's program key", () => {
  it.each([
    ['a shadowed sun', { ...NO_SUN, directionalLights: [SHADOWED_SUN] }],
    ['two shadowed suns', { ...NO_SUN, directionalLights: [SHADOWED_SUN, SHADOWED_SUN] }],
    [
      'blended splits',
      { ...NO_SUN, directionalLights: [{ ...SHADOWED_SUN, shadow: { ...SHADOW, blendSplits: true } }] },
    ],
    ['depth fog', { ...NO_SUN, fog: { ...FOG, mode: FogMode.DEPTH } }],
    [
      'a sky radiance cube',
      { ...NO_SUN, sky: { radianceCube: new THREE.WebGLCubeRenderTarget(4).texture } as SceneSky },
    ],
    [
      'sun scatter',
      {
        ...NO_SUN,
        fog: { ...FOG, sunScatter: 0.5 },
        directionalLights: [{ ...SHADOWED_SUN, shadow: undefined }],
      },
    ],
    ['no omni light', { ...NO_SUN, heldLights: { omni: false, spot: true } }],
    ['no spot light', { ...NO_SUN, heldLights: { omni: true, spot: false } }],
    [
      'a Soft High sun filter',
      { ...NO_SUN, quality: { ...GODOT_SHADER_QUALITY, directionalShadows: SHADOW_QUALITIES[4]! } },
    ],
  ])('takes %s from the render it keys for, before any draw', (_name, render) => {
    const spatial = compatibility();
    const keyFor = (specialised: Parameters<typeof specialiseSpatial>[1]) => {
      specialiseSpatial(spatial, specialised);
      return spatial.material.customProgramCacheKey();
    };
    const plain = keyFor(NO_SUN);
    expect(keyFor(render)).not.toBe(plain);
    expect(keyFor(NO_SUN)).toBe(plain);
  });
});

describe('the fullest lit program of a gl_compatibility project', () => {
  const { parameters } = new GlobalShaderUniforms(4096);
  parameters.add('wind', 'color', variant('COLOR', { r: 1, g: 1, b: 1, a: 1 }));
  const spatial = transpileSpatial(
    `shader_type spatial;
global uniform vec4 wind;
instance uniform vec4 tint;
uniform vec4 colour;
void vertex() { VERTEX += wind.xyz * tint.xyz * colour.xyz; }
void fragment() { ALBEDO = (wind * tint * colour).rgb; }
`,
    { renderingMethod: 'gl_compatibility', globals: parameters }
  );
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights: [SHADOWED_SUN, SHADOWED_SUN],
    fog: { ...FOG, mode: FogMode.DEPTH },
    sky: { radianceCube: new THREE.WebGLCubeRenderTarget(4).texture } as SceneSky,
    heldLights: { omni: true, spot: true },
  });
  const program = generatedMaterialProgram(spatial.material);

  it.each(['vertex', 'fragment'] as const)('reads at most 12 uniform blocks in the %s stage', (stage) => {
    expect(uniformBlocksOf(program[stage])).toBeLessThanOrEqual(MIN_UNIFORM_BLOCKS);
  });
});

/** One colour lane through a blend attachment's colour factors, as GL blends it. */
function blended(mode: number, source: number, alpha: number, destination: number): number {
  const { colorOp, srcColor, dstColor } = GODOT_BLEND_ATTACHMENTS[mode as 0]!;
  const factor = (name: GodotBlendFactor) =>
    ({
      zero: 0,
      one: 1,
      'src-alpha': alpha,
      'one-minus-src-alpha': 1 - alpha,
      'dst-color': destination,
      'dst-alpha': 1,
    })[name];
  const [a, b] = [source * factor(srcColor), destination * factor(dstColor)];
  return colorOp === 'add' ? a + b : b - a;
}

describe('addedPassFold', () => {
  it.each([
    ['MIX', BlendMode.MIX],
    ['ADD', BlendMode.ADD],
    ['SUB', BlendMode.SUB],
    ['PREMULT_ALPHA', BlendMode.PREMULT_ALPHA],
  ])(
    'folds an added pass of a %s material into the draw as Godot blends it after the base pass (:3257-3297)',
    (_name, mode) => {
      const [destination, base, added, alpha] = [0.3, 0.45, 0.2, 0.6];
      // The added pass blends with BLEND_MODE_ADD, SRC_ALPHA and ONE, in the transparent pass.
      const godot = blended(mode, base, alpha, destination) + added * alpha;
      const { sign, isByAlpha } = addedPassFold(mode)!;
      const folded = base + sign * added * (isByAlpha ? alpha : 1);
      expect(blended(mode, folded, alpha, destination)).toBeCloseTo(godot, 12);
    }
  );

  it('has no fold for MUL, whose base pass multiplies what the added pass adds to', () => {
    expect(addedPassFold(BlendMode.MUL)).toBeUndefined();
  });
});

describe("a gl_compatibility MUL material's added passes", () => {
  const MUL = 'shader_type spatial;\nrender_mode blend_mul;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

  function keyedFor(suns: readonly DirectionalLight[]) {
    const spatial = compatibility(MUL);
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: suns,
    });
    return spatial;
  }

  it('multiplies by the base pass alone, as Godot blends the base pass with DST_COLOR (:3283-3289)', () => {
    expect(
      lightComputes(generatedMaterialProgram(keyedFor([SHADOWED_SUN, SHADOWED_SUN]).material).fragment)
    ).toBe(1);
  });

  it('adds the later passes in a draw of their own with SRC_ALPHA and ONE, as BLEND_MODE_ADD does (:3274-3276)', () => {
    const added = keyedFor([SHADOWED_SUN, SHADOWED_SUN]).addedPassMaterial!;
    expect([added.blending, added.blendEquation, added.blendSrc, added.blendDst]).toEqual([
      THREE.CustomBlending,
      THREE.AddEquation,
      THREE.SrcAlphaFactor,
      THREE.OneFactor,
    ]);
    expect(lightComputes(generatedMaterialProgram(added).fragment)).toBe(1);
  });

  it('reads the sky radiance in the base pass alone (:3452-3453)', () => {
    const spatial = compatibility(MUL);
    const sky = { radianceCube: new THREE.WebGLCubeRenderTarget(4).texture } as SceneSky;
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: [SHADOWED_SUN, SHADOWED_SUN],
      sky,
    });
    const readsCube = (material: THREE.Material) =>
      /uniform samplerCube /.test(generatedMaterialProgram(material as never).fragment);
    expect([readsCube(spatial.material), readsCube(spatial.addedPassMaterial!)]).toEqual([true, false]);
  });

  it('gives a material of another blend mode no second draw', () => {
    expect(compatibility().addedPassMaterial).toBeUndefined();
  });
});
