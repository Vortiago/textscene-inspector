import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DecalOrder, decalExtents, hasDrawnMap, viewToDecalBox, type DecalSource } from './decalOrder.js';
import { MAX_DECALS } from '../../godot/rendering/decalAtlas.js';
import { decalAt } from './decalOrder.testkit.js';
import { collectGarbage } from '../../utils/collectGarbage.testkit.js';

const LOOK = decalAt(0).look;
const CAMERA = new THREE.Matrix4();

function sortedOrder(decals: readonly DecalSource[]): DecalOrder<DecalSource> {
  const order = new DecalOrder<DecalSource>();
  order.sort(decals, CAMERA);
  return order;
}

describe('DecalOrder', () => {
  it('drops a discarded view before sorting the next one', async () => {
    const order = sortedOrder([decalAt(-4), decalAt(-1)]);
    const previous = order.order.map((index) => new WeakRef(order.decal(index)));
    expect(previous).toHaveLength(2);
    order.clear();
    expect(order.order).toEqual([]);
    await collectGarbage(previous);
    for (const source of previous) expect(source.deref()).toBeUndefined();
    const next = decalAt(-8);
    order.sort([next], new THREE.Matrix4());
    expect(order.order.map((index) => order.decal(index))).toEqual([next]);
  });

  it('uses the outer camera for every decal after a nested sort', () => {
    const first = decalAt(-4);
    const near = decalAt(-1);
    const inner = new DecalOrder<DecalSource>();
    const moved = new THREE.Matrix4().makeTranslation(0, 0, -100);
    let sorted = false;
    const far = {
      ...first,
      get look() {
        sorted = true;
        inner.sort([], moved);
        return first.look;
      },
    };
    const order = sortedOrder([far, near]);
    expect(sorted).toBe(true);
    expect(order.decal(order.order[0]!)).toBe(near);
  });

  it('sorts the nearest decal first', () => {
    const [far, near, middle] = [decalAt(-30), decalAt(-5), decalAt(-10)];
    const order = sortedOrder([far!, near!, middle!]);
    expect(order.order.map((index) => order.decal(index))).toEqual([near, middle, far]);
  });

  it('sorts by distance, not by depth along the view axis', () => {
    const aside = { ...decalAt(0), matrixWorld: new THREE.Matrix4().makeTranslation(20, 0, -1) };
    const ahead = decalAt(-10);
    const order = sortedOrder([aside, ahead]);
    expect(order.decal(order.order[0]!)).toBe(ahead);
  });

  it('draws a decal earlier by its sorting offset', () => {
    const near = decalAt(-5);
    const offset = decalAt(-10, { sorting_offset: 6 });
    const order = sortedOrder([near, offset]);
    expect(order.decal(order.order[0]!)).toBe(offset);
  });

  it('keeps tree order for a tie', () => {
    const [first, second] = [decalAt(-5), decalAt(-5)];
    const order = sortedOrder([first!, second!]);
    expect(order.order.map((index) => order.decal(index))).toEqual([first, second]);
  });

  it('drops a decal past the end of its distance fade', () => {
    const order = sortedOrder([decalAt(-51, { distance_fade_enabled: true })]);
    expect(order.order).toEqual([]);
  });

  it('keeps a decal at the end of its distance fade', () => {
    const order = sortedOrder([decalAt(-50, { distance_fade_enabled: true })]);
    expect(order.order).toHaveLength(1);
  });

  it('keeps a far decal whose distance fade is off', () => {
    expect(sortedOrder([decalAt(-500)]).order).toHaveLength(1);
  });

  it('drops a decal whose box has collapsed', () => {
    const flat = { ...decalAt(-5), matrixWorld: new THREE.Matrix4().makeScale(1, 0, 1) };
    expect(sortedOrder([flat]).order).toEqual([]);
  });

  it('keeps the first MAX_DECALS decals of the tree', () => {
    const decals = Array.from({ length: MAX_DECALS + 3 }, (_, index) => decalAt(-1 - index * 0.01));
    const order = sortedOrder(decals);
    expect(order.order).toHaveLength(MAX_DECALS);
    expect(order.decal(order.order.at(-1)!)).toBe(decals[MAX_DECALS - 1]);
  });

  it('replaces the previous sort on the next call', () => {
    const order = sortedOrder([decalAt(-5), decalAt(-6)]);
    order.sort([decalAt(-7)], CAMERA);
    expect(order.order).toEqual([0]);
  });

  it('measures the distance from the camera, not the origin', () => {
    const order = new DecalOrder<DecalSource>();
    const [near, far] = [decalAt(-100), decalAt(0)];
    order.sort([far!, near!], new THREE.Matrix4().makeTranslation(0, 0, -99));
    expect(order.decal(order.order[0]!)).toBe(near);
  });

  describe('fade', () => {
    it('is 1 for a decal whose distance fade is off', () => {
      expect(sortedOrder([decalAt(-500)]).fade(0)).toBe(1);
    });

    it('is 1 inside the begin distance', () => {
      expect(sortedOrder([decalAt(-40, { distance_fade_enabled: true })]).fade(0)).toBe(1);
    });

    it('is 0 at the end of the fade', () => {
      expect(sortedOrder([decalAt(-50, { distance_fade_enabled: true })]).fade(0)).toBe(0);
    });

    it('is a half halfway through the fade', () => {
      expect(sortedOrder([decalAt(-45, { distance_fade_enabled: true })]).fade(0)).toBe(0.5);
    });
  });
});

describe('viewToDecalBox', () => {
  const decal = decalAt(-8);

  function boxPointOf(viewPoint: THREE.Vector3, source: DecalSource = decal, camera = CAMERA) {
    const toBox = viewToDecalBox(source, camera, new THREE.Matrix4());
    return viewPoint.clone().applyMatrix4(toBox).toArray();
  }

  it('maps the decal centre to the centre of the box: x and z at a half, y at 0', () => {
    expect(boxPointOf(new THREE.Vector3(0, 0, -8))).toEqual([0.5, 0, 0.5]);
  });

  it('maps the lower corner of the box to 0 in x and z and -1 in y', () => {
    expect(boxPointOf(new THREE.Vector3(-1, -2, -9))).toEqual([0, -1, 0]);
  });

  it('maps the upper corner of the box to 1 in x, y and z', () => {
    expect(boxPointOf(new THREE.Vector3(1, 2, -7))).toEqual([1, 1, 1]);
  });

  it('floors a collapsed size at 0.001 before it scales the box', () => {
    const thin = decalAt(0, { size: { x: 0, y: 0, z: 0 } });
    const [x, y, z] = boxPointOf(new THREE.Vector3(0.0005, 0, 0), thin);
    expect([x, y, z]).toEqual([expect.closeTo(1, 6), 0, 0.5]);
  });

  it('follows the camera: a camera at the decal sees the centre at its own origin', () => {
    const camera = new THREE.Matrix4().makeTranslation(0, 0, -8);
    expect(boxPointOf(new THREE.Vector3(0, 0, 0), decal, camera)).toEqual([0.5, 0, 0.5]);
  });

  it('writes into the target it is given and returns it', () => {
    const target = new THREE.Matrix4();
    expect(viewToDecalBox(decal, CAMERA, target)).toBe(target);
  });
});

describe('hasDrawnMap', () => {
  it('is true for an albedo map alone', () => {
    expect(hasDrawnMap(decalAt(0, {}, ['albedo']))).toBe(true);
  });

  it('is true for an emission map alone', () => {
    expect(hasDrawnMap(decalAt(0, {}, ['emission']))).toBe(true);
  });

  it('is false for a decal with no map', () => {
    expect(hasDrawnMap(decalAt(0, {}, []))).toBe(false);
  });

  it('is false for a normal map alone', () => {
    expect(hasDrawnMap(decalAt(0, {}, ['normal']))).toBe(false);
  });

  it('is false for a normal and an orm map', () => {
    expect(hasDrawnMap(decalAt(0, {}, ['normal', 'orm']))).toBe(false);
  });
});

describe('decalExtents', () => {
  it('halves the size', () => {
    expect(decalExtents(LOOK, new THREE.Vector3()).toArray()).toEqual([1, 2, 1]);
  });

  it('floors each component of the size at 0.001 before it halves', () => {
    const look = { ...LOOK, size: { x: 0, y: -3, z: 2 } };
    expect(decalExtents(look, new THREE.Vector3()).toArray()).toEqual([0.0005, 0.0005, 1]);
  });

  it('writes into the target it is given and returns it', () => {
    const target = new THREE.Vector3();
    expect(decalExtents(LOOK, target)).toBe(target);
  });
});
