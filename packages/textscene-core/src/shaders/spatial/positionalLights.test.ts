import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import * as bounds from '../pipeline/transformBox.js';
import { degToRadf } from '../../godot/math/math.js';
import { sinReal } from '../../godot/math/realSin.js';
import { ClusterElement } from '../../godot/rendering/clusterElement.js';
import { GLES3_LIGHT_DATA_ROW, GLES3_LIGHT_DATA_WORDS } from '../../godot/rendering/lightData.js';
import { buildCluster } from './cluster/cluster.js';
import {
  EVERYWHERE,
  growBoxes,
  lightBox,
  PAIRED_PROJECTOR,
  PAIRED_SOFT_SHADOWS,
  pairedLightsOf,
  pairedLightsOfFlags,
  RenderLightPairs,
  positionalLightWords,
  writeLightRow,
  type PositionalLight,
  type PositionalShadow,
} from './positionalLights.js';
import { lightAt } from './positionalLights.testkit.js';

/** 4.7.2's `LightData`'s words in std430. */
const LIGHT_WORDS = 56;

/** A camera at the origin looking down -Z, so view space is world space. */
const AT_ORIGIN = new THREE.Matrix4();

/** The floats and words of the row at `index` of `words`. */
function rowOf(words: Uint32Array, index: number) {
  const at = index * LIGHT_WORDS;
  return {
    floats: new Float32Array(words.buffer, at * 4, LIGHT_WORDS),
    words: words.subarray(at, at + LIGHT_WORDS),
  };
}

const f = Math.fround;

describe('the rows of omni and spot lights', () => {
  it('uses the outer camera when a colour getter packs an empty view', () => {
    const other = new THREE.Matrix4().makeTranslation(100, 0, 0);
    const source = lightAt(1, 0, -10);
    const light = {
      ...source,
      get color() {
        positionalLightWords([], other);
        return source.color;
      },
    };
    const { omni } = positionalLightWords([light], AT_ORIGIN);
    expect(rowOf(omni, 0).floats[0]).toBe(1);
  });

  it.each(['transform', 'range', 'shadow'])(
    'keeps the outer rows and cluster boxes during a nested %s read',
    (when) => {
      const other = new THREE.Matrix4().makeRotationY(0.4).setPosition(100, 0, 0);
      const inside = [lightAt(7, 2, -3, { shadow: shadowOf() }), areaLightAt(-6)];
      const render = () => positionalLightWords(inside, other);
      const shadow = shadowOf();
      const near = lightAt(1, 0, -10, { shadow });
      const far = lightAt(9, 0, -10);
      const spot = lightAt(0, 1, -8, { isSpot: true });
      const area = areaLightAt(-4);
      const expected = positionalLightWords([far, near, spot, area], AT_ORIGIN);
      const nested = {
        ...near,
        get transform() {
          if (when === 'transform') render();
          return near.transform;
        },
        get range() {
          if (when === 'range') render();
          return near.range;
        },
        shadow: {
          ...shadow,
          get blur() {
            if (when === 'shadow') render();
            return shadow.blur;
          },
        },
      };
      const actual = positionalLightWords([far, nested, spot, area], AT_ORIGIN);
      expect(actual.boxes).toEqual(expected.boxes);
      expect(actual.omni).toEqual(expected.omni);
      expect(actual.spot).toEqual(expected.spot);
      expect(actual.area).toEqual(expected.area);
      expect(positionalLightWords([far, nested, spot, area], AT_ORIGIN, actual).coverageChanged).toBe(false);
    }
  );

  it('reuses storage while clearing optional fields and checking coverage separately from colour', () => {
    const light = lightAt(2, 1, -4);
    const projected = {
      ...light,
      shadow: shadowOf({ paraboloidStep: [1, 0] }),
      projectorRect: new THREE.Vector4(0, 0, 1, 1),
    };
    const held = positionalLightWords([projected], AT_ORIGIN);
    const words = held.omni;
    const box = held.boxes[0];
    const edited = positionalLightWords([light], AT_ORIGIN, held);
    expect(edited.omni).toBe(words);
    expect(edited.boxes[0]).toBe(box);
    expect(edited.omni).toEqual(positionalLightWords([light], AT_ORIGIN).omni);
    expect(edited.coverageChanged).toBe(false);
    light.transform.makeScale(2, 1, 1);
    expect(positionalLightWords([light], AT_ORIGIN, held).coverageChanged).toBe(true);
  });

  it('matches a fresh pack across reordered lights, changed shapes, camera moves and removal', () => {
    const omni = lightAt(1, 0, -5);
    const spot = lightAt(0, 0, -2, { isSpot: true, spotAngle: 15 });
    const wide = { ...spot, spotAngle: 75 };
    const area = areaLightAt(-2);
    const held = positionalLightWords([], AT_ORIGIN);
    for (const lights of [[omni, spot], [spot, omni], [wide], [area], [omni], [spot], [], [wide, area]]) {
      for (const camera of [AT_ORIGIN, new THREE.Matrix4().makeRotationY(0.5)]) {
        const packed = positionalLightWords(lights, camera, held);
        const fresh = positionalLightWords(lights, camera);
        expect(packed.boxes).toEqual(fresh.boxes);
        expect(packed.omni).toEqual(fresh.omni);
        expect(packed.spot).toEqual(fresh.spot);
        expect(packed.area).toEqual(fresh.area);
        expect(positionalLightWords(lights, camera, held).coverageChanged).toBe(false);
      }
    }
  });

  it("holds 56 words per light, as std430 lays out 4.7.2's LightData", () => {
    const { omni } = positionalLightWords([lightAt(0, 0, -4), lightAt(0, 0, -6)], AT_ORIGIN);
    expect(omni.length).toBe(2 * LIGHT_WORDS);
  });

  it('writes an omni light in view space with its colour times its energy and PI', () => {
    const light = lightAt(1, 2, -3, { energy: 2, color: new THREE.Color(0.5, 0.25, 1), range: 4 });
    const { omni, spot } = positionalLightWords([light], AT_ORIGIN);
    expect(spot.length).toBe(0);
    const { floats, words } = rowOf(omni, 0);
    expect([...floats.subarray(0, 4)]).toEqual([1, 2, -3, 0.25]);
    expect([...floats.subarray(4, 7)]).toEqual([0, 0, -1]);
    expect([...floats.subarray(8, 12)]).toEqual([
      f(0.5 * 2 * Math.PI),
      f(0.25 * 2 * Math.PI),
      f(2 * Math.PI),
      1,
    ]);
    expect(floats[20]).toBe(1);
    expect(floats[21]).toBe(0);
    expect(words[49]).toBe(0xfffff);
    expect(floats[50]).toBe(1);
    expect(words[51]).toBe(2);
  });

  it('moves the light into the camera space of the render', () => {
    const camera = new THREE.Matrix4().makeTranslation(0, 0, 10);
    const { omni } = positionalLightWords([lightAt(0, 0, 0)], camera);
    expect([...rowOf(omni, 0).floats.subarray(0, 3)]).toEqual([0, 0, -10]);
  });

  it('floors a range at 0.001, as the inverse radius would grow without end', () => {
    const { omni } = positionalLightWords([lightAt(0, 0, -1, { range: 0 })], AT_ORIGIN);
    expect(rowOf(omni, 0).floats[3]).toBe(1000);
  });

  it('writes a spot light’s cone as its cosine and its attenuation as the inverse exponent', () => {
    const spot = lightAt(0, 0, -2, { isSpot: true, spotAngle: 60, spotAttenuation: 4, size: 0.5 });
    const { omni, spot: spots } = positionalLightWords([spot], AT_ORIGIN);
    expect(omni.length).toBe(0);
    const { floats } = rowOf(spots, 0);
    expect(floats[7]).toBe(0.5);
    expect(floats[15]).toBe(0.25);
    expect(floats[19]).toBe(f(0.5));
  });

  it('turns the spot light’s -Z into the camera space', () => {
    const transform = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    const { spot } = positionalLightWords([lightAt(0, 0, 0, { isSpot: true, transform })], AT_ORIGIN);
    const [x, y, z] = rowOf(spot, 0).floats.subarray(4, 7);
    expect([x, y, z].map((value) => Math.round(value! * 1e6) / 1e6 + 0)).toEqual([-1, 0, 0]);
  });

  it('orders each kind by its distance to the camera, nearest first', () => {
    const lights = [lightAt(0, 0, -9), lightAt(0, 0, -3), lightAt(0, 0, -6)];
    const { omni } = positionalLightWords(lights, AT_ORIGIN);
    expect([0, 1, 2].map((index) => rowOf(omni, index).floats[2])).toEqual([-3, -6, -9]);
  });
});

/** A shadow in a 512 texel slot at texel (1024, 512) of a 4096 atlas. */
function shadowOf(overrides: Partial<PositionalShadow> = {}): PositionalShadow {
  return {
    opacity: 0.75,
    normalBias: 1,
    bias: 0.2,
    transmittanceBias: 0.05,
    blur: 1,
    qualityRadius: 2,
    atlasRect: new THREE.Vector4(0.25, 0.125, 0.125, 0.125),
    slotTexels: 512,
    lightToWorld: new THREE.Matrix4().makeTranslation(0, 0, -4),
    ...overrides,
  };
}

describe('writeLightRow', () => {
  /** Two rows of GLES3's layout, with `light` in the second. */
  function secondRowOf(light: PositionalLight) {
    const words = new Uint32Array(2 * GLES3_LIGHT_DATA_WORDS);
    const target = { floats: new Float32Array(words.buffer), words };
    writeLightRow(light, AT_ORIGIN, target, GLES3_LIGHT_DATA_ROW, GLES3_LIGHT_DATA_WORDS);
    return { words, row: target.floats.subarray(GLES3_LIGHT_DATA_WORDS) };
  }

  it('writes each member where the layout puts it, from the row it is given', () => {
    const { words, row } = secondRowOf(
      lightAt(1, 2, -3, { range: 4, size: 0.5, bakeMode: 1, specular: 0.75, spotAngle: 60 })
    );

    expect(words.subarray(0, GLES3_LIGHT_DATA_WORDS).every((word) => word === 0)).toBe(true);
    expect([...row.subarray(0, 8)]).toEqual([1, 2, -3, 0.25, 0, 0, -1, 0.5]);
    expect([row[13], row[14], words[GLES3_LIGHT_DATA_WORDS + 19]]).toEqual([f(0.5), 1.5, 1]);
  });

  it('scales the colour by the energy times PI, below zero for a negative light', () => {
    const { row } = secondRowOf(lightAt(0, 0, 0, { energy: -2, color: new THREE.Color(1, 0.5, 0) }));
    const { color } = GLES3_LIGHT_DATA_ROW;
    expect([...row.subarray(color, color + 3)]).toEqual([f(-2 * Math.PI), f(-Math.PI), -0]);
  });

  it('takes a range of 0 as 0.001 (edge case)', () => {
    expect(secondRowOf(lightAt(0, 0, 0, { range: 0 })).row[GLES3_LIGHT_DATA_ROW.invRadius]).toBe(1000);
  });
});

describe('lightBox', () => {
  it('holds the box of an omni light in 32 bits, from the range as Godot stores it', () => {
    const { min, max } = lightBox(lightAt(1.5, 0.6, -2.3, { range: 1.6 }), new THREE.Box3());
    expect(min.toArray()).toEqual([f(1.5 - f(1.6)), f(f(0.6) - f(1.6)), f(f(-2.3) - f(1.6))]);
    expect(max.toArray()).toEqual([f(1.5 + f(1.6)), f(f(0.6) + f(1.6)), f(f(-2.3) + f(1.6))]);
  });

  it('holds the box of a spot light in 32 bits, from the angle as Godot stores it', () => {
    const { min, max } = lightBox(
      lightAt(0, 0, 0, { isSpot: true, range: 5.3, spotAngle: 35 }),
      new THREE.Box3()
    );
    const reach = f(sinReal(degToRadf(35)) * f(5.3));
    expect([min.toArray(), max.toArray()]).toEqual([
      [-reach, -reach, -f(5.3)],
      [reach, reach, 0],
    ]);
  });
});

describe('EVERYWHERE', () => {
  it('meets the box of a light at any distance', () => {
    expect(EVERYWHERE.intersectsBox(lightBox(lightAt(1e30, 0, -1e30), new THREE.Box3()))).toBe(true);
  });
});

describe('growBoxes', () => {
  it('adds the box it returns to the pool', () => {
    const pool: THREE.Box3[] = [];
    expect(growBoxes(pool)).toBe(pool[0]);
  });

  it('keeps the boxes the pool holds', () => {
    const held = new THREE.Box3();
    const pool = [held];
    growBoxes(pool);
    expect(pool[0]).toBe(held);
    expect(pool).toHaveLength(2);
  });

  it('returns a box of its own on each call (edge case)', () => {
    const pool: THREE.Box3[] = [];
    expect(growBoxes(pool)).not.toBe(growBoxes(pool));
  });
});

describe('the shadow of an omni or spot light', () => {
  it('writes an omni shadow’s slot, its paraboloid step and Godot’s biases', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0] });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow })], AT_ORIGIN);
    const { floats } = rowOf(omni, 0);
    expect(floats[21]).toBe(0.75);
    expect([...floats.subarray(24, 28)]).toEqual([0.25, 0.125, 0.125, 0.125]);
    expect([floats[4], floats[5]]).toEqual([0.125, 0]);
    expect(floats[44]).toBe(f(0.2));
    expect(floats[45]).toBe(f(10 / 512));
    expect(floats[46]).toBe(f(0.05));
  });

  it('maps the camera space into the omni light’s own space', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0] });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow })], AT_ORIGIN);
    const matrix = new THREE.Matrix4().fromArray(rowOf(omni, 0).floats, 28);
    const lightOrigin = new THREE.Vector3(0, 0, -4).applyMatrix4(matrix);
    expect(lightOrigin.toArray()).toEqual([0, 0, 0]);
  });

  it('filters an omni shadow with the Soft Low radius of 2 when the light has no size', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0], blur: 1.5 });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow, size: 0 })], AT_ORIGIN);
    const { floats } = rowOf(omni, 0);
    expect([floats[47], floats[48]]).toEqual([0, 3]);
  });

  it('searches for blockers over the omni light’s size when it has a size and a blur', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0], blur: 1.5 });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow, size: 0.25 })], AT_ORIGIN);
    const { floats } = rowOf(omni, 0);
    expect([floats[47], floats[48]]).toEqual([0.25, 1.5]);
  });

  it('scales a spot shadow’s bias by its kernel, in hundredths', () => {
    const projection = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 0.025, 5);
    const shadow = shadowOf({ bias: 0.5, blur: 1, projection });
    const { spot } = positionalLightWords([lightAt(0, 0, -4, { isSpot: true, shadow })], AT_ORIGIN);
    const { floats } = rowOf(spot, 0);
    expect(floats[48]).toBe(2);
    expect(floats[44]).toBe(f((0.5 / 100) * 2));
  });

  it('maps a point ahead of a spot light into its slot, Godot’s reversed depth on its far plane at 0', () => {
    const projection = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 0.025, 5);
    const shadow = shadowOf({ projection });
    const { spot } = positionalLightWords([lightAt(0, 0, -4, { isSpot: true, shadow })], AT_ORIGIN);
    const matrix = new THREE.Matrix4().fromArray(rowOf(spot, 0).floats, 28);
    const onAxisAtFar = new THREE.Vector4(0, 0, -9, 1).applyMatrix4(matrix);
    const [u, v, depth] = [onAxisAtFar.x, onAxisAtFar.y, onAxisAtFar.z].map((lane) => lane / onAxisAtFar.w);
    expect(u).toBeCloseTo(0.5, 6);
    expect(v).toBeCloseTo(0.5, 6);
    expect(depth).toBeCloseTo(0, 6);
  });

  it('spreads a spot light’s penumbra over its size, range and cone in units of the atlas', () => {
    const projection = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 1, 5);
    const shadow = shadowOf({ projection, blur: 1 });
    const light = lightAt(0, 0, -4, { isSpot: true, shadow, size: 0.5, range: 5, spotAngle: 45 });
    const { spot } = positionalLightWords([light], AT_ORIGIN);
    // (size / 2 / range) / tan(45°) times the slot's share of the atlas.
    expect(rowOf(spot, 0).floats[47]).toBe(f(((0.5 * 0.5) / 5) * 0.125));
  });

  it.each([
    ['omni', lightAt(0, 0, -4, { shadow: shadowOf({ blur: 1.5, qualityRadius: 4 }) }), 'omni'],
    ['spot', lightAt(0, 0, -4, { isSpot: true, shadow: shadowOf({ blur: 1.5, qualityRadius: 4 }) }), 'spot'],
    ['area', areaLightAt(-4, { shadow: shadowOf({ blur: 1.5, qualityRadius: 4 }) }), 'area'],
  ] as const)(
    "filters the %s shadow over the project quality's radius, Soft Ultra's 4 (light_storage.cpp:999, :1022, 4.7.2 :1210)",
    (_, light, kind) => {
      expect(rowOf(positionalLightWords([light], AT_ORIGIN)[kind], 0).floats[48]).toBe(6);
    }
  );

  it("filters a shadow that names no quality radius over Soft Low's 2, Godot's default (edge case)", () => {
    const { qualityRadius: _qualityRadius, ...shadow } = shadowOf({ blur: 1.5 });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow })], AT_ORIGIN);
    expect(rowOf(omni, 0).floats[48]).toBe(3);
  });

  it("scales a spot shadow's bias by the project quality's radius, Soft High's 3 (light_storage.cpp:1024)", () => {
    const shadow = shadowOf({ bias: 0.5, blur: 1, qualityRadius: 3 });
    const { spot } = positionalLightWords([lightAt(0, 0, -4, { isSpot: true, shadow })], AT_ORIGIN);
    expect(rowOf(spot, 0).floats[44]).toBe(f((0.5 / 100) * 3));
  });

  it('keeps the blur alone for a light that searches for blockers, whatever the radius (edge case)', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0], blur: 1.5, qualityRadius: 4 });
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { shadow, size: 0.25 })], AT_ORIGIN);
    expect(rowOf(omni, 0).floats[48]).toBe(1.5);
  });

  it('writes no shadow for a light without one', () => {
    const { omni } = positionalLightWords([lightAt(0, 0, -4)], AT_ORIGIN);
    const { floats } = rowOf(omni, 0);
    expect([floats[21], ...floats.subarray(24, 28)]).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('the projector of an omni or spot light', () => {
  const rect = new THREE.Vector4(0.5, 0.25, 0.25, 0.5);

  it('flips a spot projector’s rect in y, as its shadow is', () => {
    const { spot } = positionalLightWords(
      [lightAt(0, 0, -4, { isSpot: true, projectorRect: rect })],
      AT_ORIGIN
    );
    expect([...rowOf(spot, 0).floats.subarray(52, 56)]).toEqual([0.5, 0.75, 0.25, -0.5]);
  });

  it('halves an omni projector’s height for its two paraboloids', () => {
    const { omni } = positionalLightWords([lightAt(0, 0, -4, { projectorRect: rect })], AT_ORIGIN);
    expect([...rowOf(omni, 0).floats.subarray(52, 56)]).toEqual([0.5, 0.25, 0.25, 0.25]);
  });
});

/** A 2 by 1 area light at `z` facing the camera's -Z, as an AreaLight3D faces its own. */
function areaLightAt(z: number, overrides: Partial<PositionalLight> = {}): PositionalLight {
  return lightAt(0, 0, z, { area: { size: new THREE.Vector2(2, 1) }, range: 5, ...overrides });
}

describe('the row of an area light', () => {
  it('goes in its own buffer, apart from the omni and spot lights', () => {
    const { omni, spot, area } = positionalLightWords([areaLightAt(-4)], AT_ORIGIN);
    expect([omni.length, spot.length, area.length]).toEqual([0, 0, LIGHT_WORDS]);
  });

  it('writes its width along its X and its height along its Y, in view space', () => {
    const transform = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0, -4);
    const { area } = positionalLightWords([areaLightAt(-4, { transform })], AT_ORIGIN);
    const { floats } = rowOf(area, 0);
    const rounded = (from: number) => [...floats.subarray(from, from + 3)].map((v) => Math.round(v) + 0);
    expect([rounded(12), rounded(16)]).toEqual([
      [0, 2, 0],
      [-1, 0, 0],
    ]);
  });

  it('writes one over the range plus half the diagonal as its centre range', () => {
    const { area } = positionalLightWords([areaLightAt(-4)], AT_ORIGIN);
    expect(rowOf(area, 0).floats[15]).toBe(f(1 / (5 + Math.hypot(2, 1) / 2)));
  });

  it('writes its texture’s rect and highest mip where a projector’s go', () => {
    const texture = { rect: new THREE.Vector4(0.5, 0.25, 0.125, 0.25), maxMipmap: 3 };
    const light = areaLightAt(-4, { area: { size: new THREE.Vector2(2, 1), texture } });
    const { floats } = rowOf(positionalLightWords([light], AT_ORIGIN).area, 0);
    expect([...floats.subarray(52, 56), floats[19]]).toEqual([0.5, 0.25, 0.125, 0.25, 3]);
  });

  it('keeps its direction beside its shadow, as its one paraboloid takes no step', () => {
    const shadow = shadowOf({ paraboloidStep: [1, 0] });
    const { floats } = rowOf(positionalLightWords([areaLightAt(-4, { shadow })], AT_ORIGIN).area, 0);
    expect([...floats.subarray(4, 7)]).toEqual([0, 0, -1]);
  });

  it('marks the box in front of it, its sides widened by its range', () => {
    const view = { camera: new THREE.PerspectiveCamera(90, 1, 0.05, 32), width: 128, height: 128 };
    view.camera.updateMatrixWorld();
    const { boxes } = positionalLightWords([areaLightAt(-4, { range: 2 })], view.camera.matrixWorld);
    expect(boxes.map(({ type, halfSize }) => [type, halfSize.toArray()])).toEqual([
      [ClusterElement.AREA_LIGHT, [3, 2.5, 1]],
    ]);
    expect(new THREE.Vector3().setFromMatrixPosition(boxes[0]!.transform).toArray()).toEqual([0, 0, -5]);
  });
});

describe('the cluster box of an omni or spot light', () => {
  const view = (() => {
    const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 32);
    camera.updateMatrixWorld();
    return { camera, width: 128, height: 128 };
  })();

  /** The depth slices of the centre tile that `light` marks, as `[first, last]`. */
  function slicesMarked(light: PositionalLight): [number, number] {
    const cluster = buildCluster(view, positionalLightWords([light], view.camera.matrixWorld).boxes);
    const type = light.isSpot ? ClusterElement.SPOT_LIGHT : ClusterElement.OMNI_LIGHT;
    const tile =
      (2 + cluster.width * 2 + type * cluster.width * cluster.height) * (cluster.maxElementsDiv32 + 32);
    const marked = [
      ...cluster.words.subarray(tile + cluster.maxElementsDiv32, tile + cluster.maxElementsDiv32 + 32),
    ]
      .map((word, slice) => (word ? slice : -1))
      .filter((slice) => slice >= 0);
    return [marked[0]!, marked.at(-1)!];
  }

  it('marks an omni light over the depth of its sphere', () => {
    // 4 to 12 units deep of 32, in 32 slices of 1 unit.
    expect(slicesMarked(lightAt(0, 0, -8, { range: 4 }))).toEqual([4, 12]);
  });

  it('marks a spot light over its cone, from its origin down its axis', () => {
    expect(slicesMarked(lightAt(0, 0, -8, { isSpot: true, spotAngle: 20, range: 4 }))).toEqual([8, 12]);
  });

  it('marks a spot light wider than 60 degrees over its sphere, as Godot does', () => {
    expect(slicesMarked(lightAt(0, 0, -8, { isSpot: true, spotAngle: 70, range: 4 }))).toEqual([4, 12]);
  });
});

describe('the lights an instance pairs with', () => {
  /** Whether an instance on `layers` inside `box` pairs with `light`, seen through its size. */
  const pairsWithLight = (light: PositionalLight, box: THREE.Box3, layers: number) =>
    pairedLightsOf([{ ...light, size: 1 }], box, layers).hasSoftShadows;

  const unitBoxAt = (x: number, y: number, z: number) =>
    new THREE.Box3(
      new THREE.Vector3(x - 0.5, y - 0.5, z - 0.5),
      new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5)
    );

  it('measures only a light that can still add a flag on this layer', () => {
    const box = unitBoxAt(0, 0, 0);
    const plain = lightAt(0, 0, 0);
    const soft = lightAt(0, 0, 0, { size: 1 });
    const projector = lightAt(0, 0, 0, { projectorRect: new THREE.Vector4(0, 0, 1, 1) });
    const masked = { ...projector, cullMask: 2 };
    const measure = vi.spyOn(bounds, 'transformStoredBox');
    try {
      expect(pairedLightsOf([plain, soft, soft, masked, projector], box, 1)).toEqual({
        hasProjector: true,
        hasSoftShadows: true,
      });
      expect(measure).toHaveBeenCalledTimes(2);
    } finally {
      measure.mockRestore();
    }
  });

  it('reads edits to a transform and keeps previous pairing results independent', () => {
    const light = lightAt(0, 0, 0, { size: 1, projectorRect: new THREE.Vector4(0, 0, 1, 1) });
    const lights = [light];
    const box = unitBoxAt(0, 0, 0);
    const first = pairedLightsOf(lights, box, 1);
    light.transform.makeTranslation(100, 0, 0);
    expect(pairedLightsOf(lights, box, 1)).toEqual({ hasProjector: false, hasSoftShadows: false });
    expect(first).toEqual({ hasProjector: true, hasSoftShadows: true });
  });

  it('pairs an instance in front of an area light, its sides widened by its range', () => {
    const light = areaLightAt(0, { range: 2 });
    expect(pairsWithLight(light, unitBoxAt(2.5, 0, -1), 1)).toBe(true);
    expect(pairsWithLight(light, unitBoxAt(0, 0, 1), 1)).toBe(false);
  });

  it('pairs an instance whose box meets an omni light’s cube of its range', () => {
    expect(pairsWithLight(lightAt(0, 0, 0, { range: 2 }), unitBoxAt(2, 0, 0), 1)).toBe(true);
    expect(pairsWithLight(lightAt(0, 0, 0, { range: 2 }), unitBoxAt(3, 0, 0), 1)).toBe(false);
  });

  it('pairs only an instance on a layer of the light’s cull mask', () => {
    expect(pairsWithLight(lightAt(0, 0, 0, { cullMask: 2 }), unitBoxAt(1, 0, 0), 1)).toBe(false);
  });

  it('pairs a spot light only ahead of it, within the sine of its angle', () => {
    const spot = lightAt(0, 0, 0, { isSpot: true, spotAngle: 30, range: 4 });
    expect(pairsWithLight(spot, unitBoxAt(0, 0, -3), 1)).toBe(true);
    expect(pairsWithLight(spot, unitBoxAt(0, 0, 1), 1)).toBe(false);
    expect(pairsWithLight(spot, unitBoxAt(3, 0, -3), 1)).toBe(false);
  });

  it('pairs a spot light wider than 90 degrees behind it too', () => {
    const spot = lightAt(0, 0, 0, { isSpot: true, spotAngle: 100, range: 4 });
    expect(pairsWithLight(spot, unitBoxAt(0, 0, 1), 1)).toBe(true);
  });
});

describe('RenderLightPairs', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  it('binds atlas textures for the whole render even when an instance pairs with no lights', () => {
    const pairs = new RenderLightPairs();
    const rows = [
      areaLightAt(2, { cullMask: 0 }),
      lightAt(0, 0, -4, {
        cullMask: 0,
        shadow: shadowOf({ paraboloidStep: [1, 0] }),
        projectorRect: new THREE.Vector4(0, 0, 1, 1),
      }),
    ];
    pairs.update(rows);
    expect(pairs.rows).toBe(rows);
    expect(pairs.hasLayer(1)).toBe(false);
    expect([pairs.hasShadow, pairs.hasProjector, pairs.hasAreaLight]).toEqual([true, true, true]);
    pairs.update([lightAt(0, 0, -4)]);
    expect([pairs.hasShadow, pairs.hasProjector, pairs.hasAreaLight]).toEqual([false, false, false]);
  });

  it('gives the paired flags as bits, as pairedLightsOfFlags reads them', () => {
    const pairs = new RenderLightPairs();
    pairs.update([
      lightAt(0, 0, 0, { size: 1 }),
      lightAt(0, 0, 0, { projectorRect: new THREE.Vector4(0, 0, 1, 1) }),
    ]);

    expect(pairs.flagsForBox(box, 1)).toBe(PAIRED_SOFT_SHADOWS | PAIRED_PROJECTOR);
  });

  it('reads the object bounds once for many lights and again after a move', () => {
    const pairs = new RenderLightPairs();
    const lights = Array.from({ length: 32 }, (_, index) => lightAt(index + 10, 0, 0, { size: 1, range: 1 }));
    pairs.update(lights);
    const moving = box.clone();
    const min = moving.min;
    let reads = 0;
    Object.defineProperty(moving, 'min', {
      get() {
        reads++;
        return min;
      },
    });
    expect(pairs.flagsForBox(moving, 2)).toBe(0);
    expect(reads).toBe(1);
    moving.translate(new THREE.Vector3(10, 0, 0));
    reads = 0;
    expect(pairs.flagsForBox(moving, 2)).toBe(PAIRED_SOFT_SHADOWS);
    expect(reads).toBe(1);
  });

  it.each(['a new box', 'the same box'])('keeps the outer flags while a nested query uses %s', (reuse) => {
    const near = lightAt(0, 0, 0, { size: 1 });
    const object = box.clone();
    const inner = reuse === 'the same box' ? object : box.clone();
    const project = {
      ...lightAt(0, 0, 0, { projectorRect: new THREE.Vector4(0, 0, 1, 1) }),
      get cullMask() {
        inner.translate(new THREE.Vector3(100, 0, 0));
        expect(pairedLightsOf([near], inner, 1).hasSoftShadows).toBe(false);
        inner.copy(box);
        return 1;
      },
    };
    const lights = [near, project];
    expect(pairedLightsOf(lights, object, 1)).toEqual({ hasSoftShadows: true, hasProjector: true });
    const pairs = new RenderLightPairs();
    pairs.update(lights);
    expect(pairs.flagsForBox(object, 1)).toBe(PAIRED_SOFT_SHADOWS | PAIRED_PROJECTOR);
  });

  it.each(['render', 'query'])(
    'keeps the light bounds through a nested %s in the transform getter',
    (kind) => {
      const far = [lightAt(100, 0, 0, { size: 1 })];
      const inner = new RenderLightPairs();
      const origin = new THREE.Matrix4();
      const light = {
        ...lightAt(0, 0, 0, { size: 1 }),
        get transform() {
          if (kind === 'render') inner.update(far);
          else expect(pairedLightsOf(far, box, 1).hasSoftShadows).toBe(false);
          return origin;
        },
      };
      expect(pairedLightsOf([light], box, 1).hasSoftShadows).toBe(true);
      const outer = new RenderLightPairs();
      outer.update([light]);
      expect(outer.flagsForBox(box, 1)).toBe(PAIRED_SOFT_SHADOWS);
    }
  );

  it('measures a qualifying light once across draws and skips irrelevant layers', () => {
    const pairs = new RenderLightPairs();
    const light = lightAt(0, 0, 0, { size: 1, cullMask: 4 });
    const measure = vi.spyOn(bounds, 'transformStoredBox');
    try {
      pairs.update([light, lightAt(0, 0, 0)]);
      expect(pairs.hasLayer(1)).toBe(false);
      expect(pairs.hasLayer(4)).toBe(true);
      expect(pairedLightsOfFlags(pairs.flagsForBox(box, 4)).hasSoftShadows).toBe(true);
      expect(pairedLightsOfFlags(pairs.flagsForBox(box, 1)).hasSoftShadows).toBe(false);
      expect(measure).toHaveBeenCalledTimes(1);
    } finally {
      measure.mockRestore();
    }
  });

  it('matches direct pairing after moves, type and mask edits, and removal', () => {
    const pairs = new RenderLightPairs();
    const projectorRect = new THREE.Vector4(0, 0, 1, 1);
    const spot = lightAt(0, 0, 4, { isSpot: true, spotAngle: 45, size: 1 });
    const area = areaLightAt(2, { projectorRect, cullMask: 2 });
    const moved = lightAt(20, 0, 4, { size: 1 });
    for (const lights of [
      [spot, area],
      [moved, area],
      [{ ...spot, cullMask: 2, projectorRect }],
      [],
      [area, spot],
    ]) {
      pairs.update(lights);
      for (const layers of [0, 1, 2, 3]) {
        expect(pairedLightsOfFlags(pairs.flagsForBox(box, layers))).toEqual(
          pairedLightsOf(lights, box, layers)
        );
      }
    }
  });

  it('drops every candidate when a new render has no lights', () => {
    const pairs = new RenderLightPairs();
    pairs.update([lightAt(0, 0, 0, { size: 1 })]);
    pairs.update([]);
    expect(pairs.hasLayer(1)).toBe(false);
    expect(pairedLightsOfFlags(pairs.flagsForBox(box, 1))).toEqual({
      hasProjector: false,
      hasSoftShadows: false,
    });
  });
});

describe('pairedLightsOfFlags', () => {
  it.each([
    [0, false, false],
    [PAIRED_SOFT_SHADOWS, true, false],
    [PAIRED_SOFT_SHADOWS | PAIRED_PROJECTOR, true, true],
  ])('reads flags %i as soft shadows %s and projector %s', (flags, hasSoftShadows, hasProjector) => {
    expect(pairedLightsOfFlags(flags)).toEqual({ hasSoftShadows, hasProjector });
  });
});
