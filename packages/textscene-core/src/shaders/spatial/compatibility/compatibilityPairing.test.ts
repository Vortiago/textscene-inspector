import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { radToDeg } from '../../../godot/math/math.js';
import { GLES3_LIGHT_DATA_ROW, GLES3_LIGHT_DATA_WORDS } from '../../../godot/rendering/lightData.js';
import { lightAt } from '../positionalLights.testkit.js';
import type { PositionalLight } from '../positionalLights.js';
import { RenderedLights } from './compatibilityPairing.js';

/** A camera at the origin that sees x and y within 0.5 of its axis at each unit down -Z. */
const CAMERA = new THREE.PerspectiveCamera(2 * radToDeg(Math.atan(0.5)), 1, 0.1, 100);
CAMERA.updateMatrixWorld();

const boxAt = (x: number, y: number, z: number, side = 1) =>
  new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y, z), new THREE.Vector3(side, side, side));

/** The object the lights below stand round, in front of the camera. */
const OBJECT = boxAt(0, 0, -10);

/** The indices of the scene's `lights` the object in `box` on `layers` reads, in the program's order. */
function paired(
  lights: readonly PositionalLight[],
  box = OBJECT,
  layers = 1,
  lightsBefore = 0,
  holds: (light: PositionalLight) => boolean = () => true
): number[] {
  const rendered = new RenderedLights(holds);
  // The bake mode takes any number here, so it tells which light a row holds.
  rendered.show(
    lights.map((light, bakeMode) => ({ ...light, bakeMode })),
    CAMERA
  );
  rendered.pairWith(box, layers, lightsBefore);
  const rows = rendered.indices.slice(0, rendered.count);
  return rows.map(
    (row) => rendered.words.words[row * GLES3_LIGHT_DATA_WORDS + GLES3_LIGHT_DATA_ROW.bakeMode]!
  );
}

describe('the rows of the lights a render shows', () => {
  it('takes the lights last in the scene first, as Godot lists its instances', () => {
    const lights = [lightAt(0, 0, -10), lightAt(1, 0, -10)];
    expect(paired(lights)).toEqual([1, 0]);
  });

  it.each(['transform', 'colour', 'size', 'camera'])(
    'keeps the outer light through a nested %s read',
    (when) => {
      const outer = new RenderedLights(() => true);
      const inner = new RenderedLights(() => true);
      const camera = CAMERA.clone();
      if (when === 'camera') {
        camera.position.x = 100;
        camera.updateMatrixWorld();
      }
      const other = [lightAt(when === 'camera' ? 100 : 4, 0, -10, { range: 1 })];
      const source = lightAt(1, 0, -10, { range: 2 });
      const light = {
        ...source,
        get transform() {
          if (when === 'transform' || when === 'camera') inner.show(other, camera);
          return source.transform;
        },
        get color() {
          if (when === 'colour') inner.show(other, camera);
          return source.color;
        },
        get size() {
          if (when === 'size') inner.show(other, camera);
          return source.size;
        },
      };
      outer.show([light], CAMERA);
      outer.pairWith(OBJECT, 1, 0);
      expect(outer.count).toBe(1);
      expect(outer.words.floats[GLES3_LIGHT_DATA_ROW.position]).toBe(1);
      expect(outer.words.floats[GLES3_LIGHT_DATA_ROW.invRadius]).toBe(0.5);
    }
  );

  it('leaves out a light past the camera frustum, which keeps its place among the 8 of an object', () => {
    const inView = Array.from({ length: 8 }, () => lightAt(0, 0, -10, { range: 6 }));
    const behind = (lightEnergy: number) => lightAt(0, 0, 3, { range: 2.9, lightEnergy });
    const large = boxAt(0, 0, -5, 12);

    expect(paired([...inView, behind(0.1)], large)).toHaveLength(8);
    expect(paired([...inView, behind(9)], large)).toHaveLength(7);
  });

  it('takes only the lights of its own type', () => {
    const lights = [lightAt(0, 0, -10), lightAt(0, 0, -10, { isSpot: true }), lightAt(0, 0, -10)];
    expect(paired(lights, OBJECT, 1, 0, (light) => light.isSpot)).toEqual([1]);
  });

  describe('of more lights than the 32 it holds', () => {
    /** `count` small lights in a row across the view, each out of reach of its neighbours. */
    const inRow = (count: number) =>
      Array.from({ length: count }, (_, index) => lightAt(index * 0.25 - 4, 0, -10, { range: 0.1 }));
    const objectOf = (index: number) => boxAt(index * 0.25 - 4, 0, -10, 0.1);

    it('shows the last ones in the scene', () => {
      expect(paired(inRow(33), objectOf(0))).toEqual([]);
      expect(paired(inRow(33), objectOf(1))).toEqual([1]);
    });

    it('gives the place of a light that has faded out by distance to another', () => {
      const faded = lightAt(0, 2, -10, { energy: 0, lightEnergy: 1 });
      expect(paired([...inRow(32), faded], objectOf(0))).toEqual([0]);
    });
  });

  it('keeps its words at one version while no light and no camera moves', () => {
    const rendered = new RenderedLights(() => true);
    const light = lightAt(1, 0, -10);
    rendered.show([light], CAMERA);
    const { version } = rendered.words;
    rendered.show([{ ...light }], CAMERA);

    expect(rendered.words.version).toBe(version);
  });
});

describe('the lights of one object', () => {
  it('pairs again for a moving object, a layer edit and a light that moves in place', () => {
    const render = new RenderedLights(() => true);
    const box = boxAt(0, 0, -10);
    const lights = [lightAt(0, 0, -10, { range: 1 }), lightAt(3, 0, -10, { range: 1, cullMask: 2 })];
    const indices = (layers: number) => {
      render.pairWith(box, layers, 0);
      return render.indices.slice(0, render.count);
    };
    render.show(lights, CAMERA);
    expect(indices(1)).toEqual([1]);
    box.translate(new THREE.Vector3(3, 0, 0));
    expect(indices(1)).toEqual([]);
    expect(indices(2)).toEqual([0]);
    expect(indices(3)).toEqual([0]);
    lights[0]!.transform.setPosition(3, 0, -10);
    render.show(lights, CAMERA);
    expect(indices(3)).toEqual([0, 1]);
    lights.pop();
    render.show(lights, CAMERA);
    expect(indices(3)).toEqual([0]);
  });

  it('reads the current light scores, visibility and scene order for the same object', () => {
    const render = new RenderedLights(() => true);
    const near = Array.from({ length: 8 }, (_, index) => lightAt(1, 0, -10, { pairingRank: index + 1 }));
    const far = { ...lightAt(2, 0, -10, { pairingRank: 0 }), lightEnergy: 1, energy: 1 };
    const lights = [far, ...near];
    const selected = (lightsBefore = 0) => {
      render.pairWith(OBJECT, 1, lightsBefore);
      return render.indices.slice(0, render.count);
    };
    render.show(lights, CAMERA);
    expect(selected()).not.toContain(8);
    far.lightEnergy = 2;
    render.show(lights, CAMERA);
    expect(selected()).toContain(8);
    expect(selected(lights.length)).not.toContain(8);
    expect(selected()).toContain(8);
    far.energy = 0;
    render.show(lights, CAMERA);
    expect(selected()).toHaveLength(7);
  });

  it('pairs only a light whose cull mask holds a layer of the object', () => {
    const lights = [lightAt(0, 0, -10, { cullMask: 2 }), lightAt(0, 0, -10, { cullMask: 5 })];
    expect(paired(lights)).toEqual([1]);
    expect(paired(lights, OBJECT, 2)).toEqual([0]);
  });

  it('pairs no light whose box misses the box of the object', () => {
    const lights = [lightAt(3, 0, -10, { range: 2 }), lightAt(3, 0, -10, { range: 3 })];
    expect(paired(lights)).toEqual([1]);
  });

  it('pairs no light whose box only touches the box of the object (edge case)', () => {
    expect(paired([lightAt(0, 5.5, -10)])).toEqual([]);
    expect(paired([lightAt(0, 5.4, -10)])).toEqual([0]);
  });

  it('reads the box of a spot light, which lies down its -Z', () => {
    const lights = [
      lightAt(0, 0, -10.6, { isSpot: true, range: 3 }),
      lightAt(0, 0, -9.4, { isSpot: true, range: 3 }),
    ];
    expect(paired(lights)).toEqual([1]);
  });

  it('keeps the 8 lights with the lowest distance over range times energy', () => {
    const near = Array.from({ length: 8 }, () => lightAt(1, 0, -10));
    const strong = lightAt(2, 0, -10, { lightEnergy: 4 });
    const far = lightAt(2, 0, -10);

    expect(paired([strong, far, ...near]).sort((a, b) => a - b)).toEqual([0, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('scores a light by its own energy, not by its fade or its sign', () => {
    const near = Array.from({ length: 8 }, () => lightAt(1, 0, -10));
    const faded = lightAt(1, 0, -10, { energy: -0.001, lightEnergy: 2 });

    expect(paired([faded, ...near])).toContain(0);
  });

  it('tries the first 32 lights that reach the object and no later one', () => {
    const lights = Array.from({ length: 33 }, () => lightAt(1, 0, -10));
    const best = lightAt(0, 0, -10, { lightEnergy: 9 });

    expect(paired([best, ...lights])).not.toContain(0);
    expect(paired([...lights, best])).toContain(33);
  });

  describe('of nine equal lights', () => {
    /** The first ranks last, so the order of the ranks is not the order of the scene. */
    const equal = Array.from({ length: 9 }, (_, index) =>
      lightAt(1, 0, -10, { pairingRank: (index + 4) % 9 })
    );
    const leftOut = (lightsBefore: number) => {
      const kept = paired(equal, OBJECT, 1, lightsBefore);
      return equal.findIndex((_, index) => !kept.includes(index));
    };

    it('leaves out the last by rank for an object before them in the scene', () => {
      expect(leftOut(0)).toBe(4);
    });

    it('leaves out the first in the scene for an object after them', () => {
      expect(leftOut(9)).toBe(0);
    });

    it('takes the ones after the object by rank first, then the ones before it', () => {
      expect(leftOut(5)).toBe(0);
      expect(leftOut(1)).toBe(0);
    });
  });

  it('pairs no light when the render shows none (edge case)', () => {
    expect(paired([])).toEqual([]);
  });
});
