import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CasterPlanes, ShadowView, furthest } from './casterPlanes.js';

const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 1, 10);
const view = new ShadowView().set(camera);

function box(x: number, z: number) {
  return new THREE.Box3(new THREE.Vector3(x, 0, z), new THREE.Vector3(x + 0.2, 0.2, z + 0.2));
}

describe('the positional light volume', () => {
  it('rejects an omni at its range and a spotlight shining away even when their boxes reach the view', () => {
    const origin = new THREE.Vector3(4, 0, -5);
    expect(view.seesLight(origin, 2, null, 0)).toBe(false);
    expect(view.seesLight(origin, 3, null, 0)).toBe(true);
    expect(view.seesLight(origin, 3, new THREE.Vector3(7, 0, -5), 1)).toBe(false);
    expect(view.seesLight(origin, 3, new THREE.Vector3(1, 0, -5), 1)).toBe(true);
  });

  it('keeps shadow casters between an offscreen light and the view', () => {
    const planes = new CasterPlanes();
    planes.set(view, new THREE.Vector3(4, 0, -5), false);
    expect(planes.holds(box(3, -5))).toBe(true);
    expect(planes.holds(box(3, -9))).toBe(false);
    expect(planes.holds(box(5, -5))).toBe(false);
    expect(planes.holds(box(-1, -8))).toBe(true);
  });

  it('clips to the camera when the light is inside, then forgets the clip for a full draw', () => {
    const planes = new CasterPlanes();
    const origin = new THREE.Vector3(0, 0, -5);
    planes.set(view, origin, false);
    expect(planes.holds(box(2, -6))).toBe(true);
    expect(planes.holds(box(2.01, -6))).toBe(false);
    planes.set(null, origin, false);
    expect(planes.holds(box(2.01, -6))).toBe(true);
  });

  it('tests the corner furthest inside each plane, including a box touching it', () => {
    const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 2);
    expect(furthest(plane, box(2, -6))).toBe(0);
    expect(furthest(plane, box(1, -6))).toBe(1);
    expect(furthest(plane, box(3, -6))).toBe(-1);
  });
});
