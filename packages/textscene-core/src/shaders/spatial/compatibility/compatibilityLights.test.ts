import * as THREE from 'three';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { GLES3_LIGHT_DATA_WORDS } from '../../../godot/rendering/lightData.js';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';
import { TemplateUniforms } from '../../template/templateUniforms.js';
import { uniformBlocksOf } from '../../template/programLimits.testkit.js';
import type { HeldLights } from '../packedSpecialisation.js';
import type { PositionalLight } from '../positionalLights.js';
import { lightAt } from '../positionalLights.testkit.js';
import { specialiseSpatial, type PairedObject, type SpatialScene } from '../spatialBindings.js';
import { transpileSpatial } from '../transpileSpatial.js';
import { bindPositionalLights, declareHeldLights, heldLightDefines } from './compatibilityLights.js';

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';
const UNSHADED = 'shader_type spatial;\nrender_mode unshaded;\n';

function surfaceOf(code = LIT, heldLights?: HeldLights) {
  const surface = transpileSpatial(code, { renderingMethod: 'gl_compatibility' });
  specialiseSpatial(surface, {
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights: [],
    ...(heldLights && { heldLights }),
  });
  return surface;
}

const CAMERA = new THREE.PerspectiveCamera(75, 1, 0.05, 100);
CAMERA.position.set(0, 0, 10);
CAMERA.updateMatrixWorld();

const objectAt = (x: number, layers = 1): PairedObject => ({
  box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, 0, 0), new THREE.Vector3(1, 1, 1)),
  layers,
  lightsBefore: 0,
});

const sceneOf = (positionalLights: readonly PositionalLight[], drawn: Partial<SpatialScene> = {}) =>
  ({ camera: CAMERA, positionalLights, ...drawn }) as SpatialScene;

/** The rows the last bound draw of `surface` reads, by the light's x in view space. */
function drawnLights(surface: ReturnType<typeof surfaceOf>, type: 'omni' | 'spot'): number[] {
  const count = (surface.uniforms.get(`${type}_light_count`) as UniformNode<'uint', number>).value;
  const indices = (surface.uniforms.get(`${type}_light_indices`) as unknown as { array: number[] }).array;
  const block = surface.blocks.get(type === 'omni' ? 'OmniLightData' : 'SpotLightData')!;
  const { floats } = block.node.wordsOf({} as NodeFrame)!;
  return indices.slice(0, count).map((row) => floats[row * GLES3_LIGHT_DATA_WORDS]!);
}

describe('bindPositionalLights', () => {
  const left = lightAt(-3, 0, 0, { range: 2 });
  const right = lightAt(3, 0, 0, { range: 2 });

  it('gives two objects of one material each the lights that reach it', () => {
    const surface = surfaceOf();
    const lights = [left, right];

    bindPositionalLights(surface, sceneOf(lights, { pairedObject: objectAt(-3) }));
    expect(drawnLights(surface, 'omni')).toEqual([-3]);

    bindPositionalLights(surface, sceneOf(lights, { pairedObject: objectAt(3) }));
    expect(drawnLights(surface, 'omni')).toEqual([3]);
  });

  it('keeps omni and spot lights in rows of their own', () => {
    const surface = surfaceOf();
    bindPositionalLights(surface, sceneOf([left, lightAt(2, 0, 0, { isSpot: true })]));

    expect([drawnLights(surface, 'omni'), drawnLights(surface, 'spot')]).toEqual([[-3], [2]]);
  });

  it('pairs by the layers of the object', () => {
    const surface = surfaceOf();
    bindPositionalLights(
      surface,
      sceneOf([lightAt(0, 0, 0, { cullMask: 2 })], { pairedObject: objectAt(0, 1) })
    );
    expect(drawnLights(surface, 'omni')).toEqual([]);

    bindPositionalLights(
      surface,
      sceneOf([lightAt(0, 0, 0, { cullMask: 2 })], { pairedObject: objectAt(0, 3) })
    );
    expect(drawnLights(surface, 'omni')).toEqual([0]);
  });

  it('reads the lights from the camera of each render', () => {
    const surface = surfaceOf();
    const lights = [right];
    const other = CAMERA.clone();
    other.position.x = 1;
    other.updateMatrixWorld();

    bindPositionalLights(surface, sceneOf(lights));
    bindPositionalLights(surface, sceneOf(lights, { camera: other }));

    expect(drawnLights(surface, 'omni')).toEqual([2]);
  });

  it('sorts the lights by the ranks the scene writes as the draw reads its object', () => {
    const surface = surfaceOf();
    const lights = Array.from({ length: 9 }, (_, index) => lightAt(index, 0, 0, { range: 20 }));
    const pairedObject: PairedObject = {
      box: new THREE.Box3(new THREE.Vector3(0, -5, 0), new THREE.Vector3(8, 5, 0)),
      layers: 1,
      get lightsBefore() {
        lights.forEach((light, index) => Object.assign(light, { pairingRank: index }));
        return 0;
      },
    };
    bindPositionalLights(surface, sceneOf(lights, { pairedObject }));

    expect(drawnLights(surface, 'omni')).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('leaves the lights of the colour draw to a depth draw between two', () => {
    const surface = surfaceOf();
    bindPositionalLights(surface, sceneOf([left]));
    bindPositionalLights(surface, sceneOf([], { drawsColour: false }));

    expect(drawnLights(surface, 'omni')).toEqual([-3]);
  });

  it('lights a surface with no light at all by none (edge case)', () => {
    const surface = surfaceOf();
    bindPositionalLights(surface, sceneOf([]));
    expect([drawnLights(surface, 'omni'), drawnLights(surface, 'spot')]).toEqual([[], []]);
  });

  it('measures no object in a render with no light', () => {
    const box = vi.fn(() => new THREE.Box3());
    const pairedObject = Object.defineProperty({ ...objectAt(0) }, 'box', { get: box });
    bindPositionalLights(surfaceOf(), sceneOf([], { pairedObject }));
    expect(box).not.toHaveBeenCalled();
  });

  it('binds nothing to an unshaded surface, whose program reads no light (edge case)', () => {
    const surface = surfaceOf(UNSHADED);
    expect(() => bindPositionalLights(surface, sceneOf([left]))).not.toThrow();
  });
});

describe('the light types a program reads', () => {
  /** The rows of the lights, and the indices of the drawn ones. */
  const BLOCKS_OF_A_TYPE = 2;
  const blocksOf = (heldLights?: HeldLights) =>
    uniformBlocksOf(generatedMaterialProgram(surfaceOf(LIT, heldLights).material).fragment);

  it('are the ones the scene holds', () => {
    const neither = blocksOf({ omni: false, spot: false });
    const added = [
      { omni: true, spot: true },
      { omni: true, spot: false },
      { omni: false, spot: true },
    ].map((held) => blocksOf(held) - neither);

    expect(added).toEqual([2 * BLOCKS_OF_A_TYPE, BLOCKS_OF_A_TYPE, BLOCKS_OF_A_TYPE]);
  });

  it('are both for a host that tells of none', () => {
    expect(blocksOf()).toBe(blocksOf({ omni: true, spot: true }));
  });
});

describe('heldLightDefines', () => {
  /** The defines of a program once the scene holds the types whose `disable` constants are off. */
  function definesWithout(...disabled: readonly string[]) {
    const uniforms = new TemplateUniforms();
    declareHeldLights(uniforms);
    for (const name of disabled) uniforms.specialisations.get(name)!.value = false;
    return heldLightDefines(uniforms.specialisations);
  }

  it('leaves out both types until a render tells which the scene holds', () => {
    expect(definesWithout()).toBe('#define DISABLE_LIGHT_OMNI\n#define DISABLE_LIGHT_SPOT\n');
  });

  it('leaves out the type the scene holds none of', () => {
    expect(definesWithout('disable_light_omni')).toBe('#define DISABLE_LIGHT_SPOT\n');
    expect(definesWithout('disable_light_spot')).toBe('#define DISABLE_LIGHT_OMNI\n');
  });

  it('leaves out nothing in a scene that holds both', () => {
    expect(definesWithout('disable_light_omni', 'disable_light_spot')).toBe('');
  });

  it('leaves out nothing for a program that declared no types (edge case)', () => {
    expect(heldLightDefines(new Map())).toBe('');
  });
});
