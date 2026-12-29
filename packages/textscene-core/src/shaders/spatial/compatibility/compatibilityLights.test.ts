import * as THREE from 'three';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { GLES3_LIGHT_DATA_ROW, GLES3_LIGHT_DATA_WORDS } from '../../../godot/rendering/lightData.js';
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

  it("keeps the outer material's rows when a light getter binds another with the same camera", () => {
    const outer = surfaceOf();
    const inner = surfaceOf();
    const camera = CAMERA.clone();
    const nested = sceneOf([lightAt(4, 0, 0)], { camera });
    const first = lightAt(1, 0, 0);
    const scene = sceneOf(
      [
        {
          ...first,
          get color() {
            bindPositionalLights(inner, nested);
            return first.color;
          },
        },
        lightAt(2, 0, 0),
      ],
      { camera }
    );
    for (let draw = 0; draw < 2; draw++) {
      bindPositionalLights(outer, scene);
      expect(drawnLights(inner, 'omni')).toEqual([4]);
      expect(drawnLights(outer, 'omni')).toEqual([2, 1]);
    }
  });

  it('reuses the camera light rows across direct writes for different materials', () => {
    const camera = CAMERA.clone();
    const light = lightAt(1, 0, 0);
    let transforms = 0;
    const scene = sceneOf(
      [
        {
          ...light,
          get transform() {
            transforms++;
            return light.transform;
          },
        },
      ],
      { camera }
    );
    const first = surfaceOf();
    const second = surfaceOf();
    bindPositionalLights(first, scene);
    transforms = 0;
    bindPositionalLights(second, scene);
    bindPositionalLights(first, scene);
    // At most one comparison per draw. A fresh box, position and direction would each read the transform.
    expect(transforms).toBeLessThanOrEqual(2);
    expect(drawnLights(first, 'omni')).toEqual([1]);
    expect(drawnLights(second, 'omni')).toEqual([1]);
  });

  it('keeps an uploaded light block when another camera supplies identical words', () => {
    const surface = surfaceOf();
    const scene = sceneOf([lightAt(2, 0, 0)], { camera: CAMERA.clone() });
    const other = { ...scene, camera: scene.camera.clone() };
    const read = () => surface.blocks.get('OmniLightData')!.node.wordsOf({} as NodeFrame)!;
    bindPositionalLights(surface, scene);
    const uploaded = read();
    const { version } = uploaded;
    bindPositionalLights(surface, other);
    expect(read()).toBe(uploaded);
    expect(read().version).toBe(version);
    other.camera.position.x = 1;
    other.camera.updateMatrixWorld();
    bindPositionalLights(surface, other);
    expect(read().version).toBeGreaterThan(version);
    expect(drawnLights(surface, 'omni')).toEqual([1]);
    bindPositionalLights(surface, scene);
    expect(drawnLights(surface, 'omni')).toEqual([2]);
  });

  it('keeps the last direct write of each material while a host edits lights in place', () => {
    const first = surfaceOf();
    const second = surfaceOf();
    const camera = CAMERA.clone();
    const light = { ...lightAt(1, 0, 0), lightEnergy: 1 };
    const scene = sceneOf([light], { camera });
    bindPositionalLights(first, scene);
    light.transform.setPosition(2, 0, 0);
    bindPositionalLights(second, scene);
    expect(drawnLights(first, 'omni')).toEqual([1]);
    expect(drawnLights(second, 'omni')).toEqual([2]);

    light.energy = 0;
    bindPositionalLights(first, scene);
    expect(drawnLights(first, 'omni')).toEqual([]);
    light.lightEnergy = 0;
    light.isSpot = true;
    bindPositionalLights(first, scene);
    expect(drawnLights(first, 'omni')).toEqual([]);
    expect(drawnLights(first, 'spot')).toEqual([2]);

    light.cullMask = 2;
    bindPositionalLights(first, scene);
    expect(drawnLights(first, 'spot')).toEqual([]);
    light.cullMask = 1;
    camera.position.x = 1;
    camera.updateMatrixWorld();
    bindPositionalLights(first, scene);
    expect(drawnLights(first, 'spot')).toEqual([1]);
    expect(drawnLights(second, 'omni')).toEqual([2]);
  });

  it('writes a new colour on the same light and keeps other materials on the old colour', () => {
    const first = surfaceOf();
    const second = surfaceOf();
    const light = lightAt(0, 0, 0);
    const scene = sceneOf([light], { camera: CAMERA.clone() });
    const words = (surface: typeof first) =>
      surface.blocks.get('OmniLightData')!.node.wordsOf({} as NodeFrame)!.words;
    bindPositionalLights(first, scene);
    const initial = words(first).slice();
    light.color.setRGB(0.1, 0.5, 0.9);
    bindPositionalLights(second, scene);
    expect(words(second)).not.toEqual(initial);
    expect(words(first)).toEqual(initial);
    // Only the second material has the new colour. The next changed range covers only the new position.
    light.transform.setPosition(2, 0, 0);
    bindPositionalLights(second, scene);
    bindPositionalLights(first, scene);
    expect(words(first)).toEqual(words(second));
  });

  it('reads all the lights after a host getter interrupted a change', () => {
    const surface = surfaceOf();
    const first = lightAt(1, 0, 0);
    const other = lightAt(2, 0, 0);
    let fail = false;
    const scene = sceneOf(
      [
        first,
        {
          ...other,
          get transform() {
            if (fail) throw new Error('light unavailable');
            return other.transform;
          },
        },
      ],
      { camera: CAMERA.clone() }
    );
    bindPositionalLights(surface, scene);
    first.transform.setPosition(3, 0, 0);
    fail = true;
    expect(() => bindPositionalLights(surface, scene)).toThrow('light unavailable');
    fail = false;
    bindPositionalLights(surface, scene);
    expect(drawnLights(surface, 'omni')).toEqual([2, 3]);
  });

  it('keeps the sign of zero when a host changes the spot attenuation', () => {
    const surface = surfaceOf();
    const light = { ...lightAt(0, 0, 0, { isSpot: true }), spotAttenuation: 0 };
    const scene = sceneOf([light], { camera: CAMERA.clone() });
    const attenuation = () => {
      bindPositionalLights(surface, scene);
      const rows = surface.blocks.get('SpotLightData')!.node.wordsOf({} as NodeFrame)!;
      return rows.floats[GLES3_LIGHT_DATA_ROW.coneAttenuation];
    };
    expect(attenuation()).toBe(Infinity);
    light.spotAttenuation = -0;
    expect(attenuation()).toBe(-Infinity);
  });

  it('pairs by the new ranks and projection when a host updates the same scene', () => {
    const surface = surfaceOf();
    const camera = CAMERA.clone();
    const lights = Array.from({ length: 9 }, (_, index) => ({
      ...lightAt(index, 0, 0, { range: 20 }),
      pairingRank: index,
    }));
    const scene = sceneOf(lights, { camera, pairedObject: objectAt(4) });
    const selected = () => {
      bindPositionalLights(surface, scene);
      return drawnLights(surface, 'omni');
    };
    expect(selected()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    lights[8]!.pairingRank = -1;
    expect(selected().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    camera.near = 40;
    camera.updateProjectionMatrix();
    expect(selected()).toEqual([]);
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

  it.each([
    ['a render with no light', LIT, []],
    ['an unshaded surface, whose program reads no light', UNSHADED, [left]],
  ])('measures no object for %s', (_, code, lights) => {
    const box = vi.fn(() => new THREE.Box3());
    const pairedObject = Object.defineProperty({ ...objectAt(0) }, 'box', { get: box });
    bindPositionalLights(surfaceOf(code), sceneOf(lights, { pairedObject }));
    expect(box).not.toHaveBeenCalled();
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
