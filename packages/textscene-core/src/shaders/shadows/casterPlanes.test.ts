import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CasterPlanes, ShadowView, outsidePlane } from './casterPlanes.js';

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

  it('updates a light and its view in place between fits', () => {
    const moving = camera.clone();
    const currentView = new ShadowView().set(moving);
    const origin = new THREE.Vector3(0, 0, -5);
    const planes = new CasterPlanes();
    const caster = box(3, -5);
    planes.set(currentView, origin, false);
    expect(planes.holds(caster)).toBe(false);
    origin.x = 4;
    planes.set(currentView, origin, false);
    expect(planes.holds(caster)).toBe(true);
    origin.x = 0;
    moving.position.x = 3;
    moving.updateMatrixWorld();
    planes.set(currentView.set(moving), origin, false);
    expect(planes.holds(caster)).toBe(true);
    moving.zoom = 4;
    moving.updateProjectionMatrix();
    planes.set(currentView.set(moving), origin, false);
    expect(planes.holds(box(4, -5))).toBe(false);
  });

  it('distinguishes a light position from a direction with the same components', () => {
    const planes = new CasterPlanes();
    const light = new THREE.Vector3(1, 0, 0);
    const caster = box(3, -5);
    planes.set(view, light, true);
    expect(planes.holds(caster)).toBe(true);
    planes.set(view, light, false);
    expect(planes.holds(caster)).toBe(false);
  });

  it('keeps the planes of two views separate when the light does not move', () => {
    const nested = camera.clone();
    nested.position.x = 5;
    nested.updateMatrixWorld();
    const inner = new ShadowView().set(nested);
    const planes = new CasterPlanes();
    const origin = new THREE.Vector3(0, 0, -5);
    const caster = box(4, -5);
    planes.set(view, origin, false);
    expect(planes.holds(caster)).toBe(false);
    planes.set(inner, origin, false);
    expect(planes.holds(caster)).toBe(true);
    planes.set(view, origin, false);
    expect(planes.holds(caster)).toBe(false);
  });
});

describe('outsidePlane', () => {
  const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 2);

  it('rejects a caster touching a split plane only for a strict test', () => {
    expect(outsidePlane(plane, box(2, -6), 'inclusive')).toBe(false);
    expect(outsidePlane(plane, box(2, -6), 'strict')).toBe(true);
  });

  it('accepts a box with a corner inside either side of a plane', () => {
    expect(outsidePlane(plane, box(1, -6), 'strict')).toBe(false);
    expect(outsidePlane(plane, box(1.9, -6), 'strict')).toBe(false);
    expect(outsidePlane(plane.clone().negate(), box(1.9, -6), 'strict')).toBe(false);
  });

  it('rejects a box entirely outside the plane', () => {
    expect(outsidePlane(plane, box(3, -6), 'inclusive')).toBe(true);
    expect(outsidePlane(plane, box(3, -6), 'strict')).toBe(true);
  });
});
