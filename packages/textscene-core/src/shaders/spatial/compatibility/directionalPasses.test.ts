import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { Specialisation } from '../../template/specialisation.js';
import type { DirectionalLight, DirectionalShadow } from '../directionalLights.js';
import { writeSpatialBindings } from '../spatialBindings.js';
import { transpileSpatial } from '../transpileSpatial.js';
import { firstPassDefines } from './directionalPasses.js';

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

const firstPass = (flags: number) => new Map([['directional_pass_0', new Specialisation('uint', flags)]]);

/** The fragment shader of `source` drawn under `suns`, after the frame that picks its light passes. */
function fragmentUnder(suns: readonly DirectionalLight[], source = LIT): string {
  const spatial = transpileSpatial(source, { renderingMethod: 'gl_compatibility' });
  writeSpatialBindings(spatial, {
    camera: new THREE.PerspectiveCamera(),
    width: 64,
    height: 64,
    time: 0,
    ambientLight: new THREE.Color(),
    emissiveExposure: 1,
    hasEnvironment: true,
    directionalLights: suns,
  });
  return generatedMaterialProgram(spatial.material).fragment;
}

/** The definitions of `light_compute` in `fragment`: each light pass emits its own. */
const lightComputes = (fragment: string) => fragment.match(/_results sl\d+_light_compute \(/g)?.length ?? 0;

describe('firstPassDefines', () => {
  it("defines the first pass's flags and Godot's default soft shadow filter", () => {
    expect(firstPassDefines(firstPass(1 | 2), false)).toBe(
      '#define SHADOW_MODE_PCF_5\n#define USE_ADDITIVE_LIGHTING\n#define LIGHT_USE_PSSM2\n'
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

  it('names each struct of the two passes once, as GLSL refuses a struct defined twice', () => {
    const structs = fragmentUnder([SHADOWED_SUN, SHADOWED_SUN]).match(/^struct \w+/gm) ?? [];
    expect(new Set(structs).size).toBe(structs.length);
  });
});
