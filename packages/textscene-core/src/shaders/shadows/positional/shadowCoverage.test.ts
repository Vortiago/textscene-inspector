import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { renderInGodotRows } from '../../pipeline/godotRows';
import { ShadowCoverage } from './shadowCoverage';
import type { ViewingCamera } from '../directional/fitDirectionalShadowBox';

const NEAR = 0.05;

function omniShadowCoverage(position: THREE.Vector3, range: number, camera: ViewingCamera): number {
  const target = { coverage: 0 };
  new ShadowCoverage().set(camera).omni(position, range, target);
  return target.coverage;
}

function spotShadowCoverage(
  position: THREE.Vector3,
  direction: THREE.Vector3,
  range: number,
  angle: number,
  camera: ViewingCamera
): number {
  const target = { coverage: 0 };
  new ShadowCoverage().set(camera).spot(position, direction, range, angle, target);
  return target.coverage;
}

/** At the origin, looking down -z, with a square 90-degree view: each near-plane half extent is `NEAR`. */
function squareCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(90, 1, NEAR, 100);
  camera.updateMatrixWorld();
  return camera;
}

describe('shadow coverage during a render', () => {
  it('writes a new coverage into the same request after a lens change', () => {
    const camera = squareCamera();
    const coverage = new ShadowCoverage().set(camera);
    const target = { coverage: 0 };
    const position = new THREE.Vector3(0, 0, -10);
    coverage.omni(position, 2, target);
    expect(target.coverage).toBeCloseTo(0.2, 9);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    coverage.set(camera).omni(position, 2, target);
    expect(target.coverage).toBeCloseTo(0.4, 9);
  });

  it('keeps the coverage of a nested camera separate from the outer camera', () => {
    const outer = new ShadowCoverage().set(squareCamera());
    const inner = new ShadowCoverage().set(new THREE.OrthographicCamera(-5, 5, 5, -5, NEAR, 100));
    const position = new THREE.Vector3(0, 0, -10);
    const target = { coverage: 0 };
    inner.omni(position, 2, target);
    expect(target.coverage).toBeCloseTo(0.4, 9);
    outer.omni(position, 2, target);
    expect(target.coverage).toBeCloseTo(0.2, 9);
  });

  it.each([
    new THREE.PerspectiveCamera(90, 0.75, NEAR, 100),
    squareCamera(),
    new THREE.PerspectiveCamera(90, 1.75, NEAR, 100),
    new THREE.OrthographicCamera(-3, 3, 4, -4, NEAR, 100),
  ])('keeps both near-plane extents positive when clip y turns (camera %#)', (camera) => {
    const position = new THREE.Vector3(0, 0, -10);
    const direction = new THREE.Vector3(0, 0, -1);
    const omni = () => omniShadowCoverage(position, 2, camera);
    const spot = () => spotShadowCoverage(position, direction, 2, Math.PI / 5, camera);
    const upright = [omni(), spot()];
    const render = () => expect([omni(), spot()]).toEqual(upright);
    renderInGodotRows({ render } as unknown as THREE.WebGLRenderer, new THREE.Scene(), camera);
  });
});

describe('omniShadowCoverage', () => {
  it('is the projected range diameter over the summed near-plane half extents', () => {
    // A range of 2 at depth 10 projects to 0.2 of the near distance: 2 * 0.2 / (1 + 1).
    expect(omniShadowCoverage(new THREE.Vector3(0, 0, -10), 2, squareCamera())).toBeCloseTo(0.2, 9);
  });

  it('halves when the light is twice as far', () => {
    expect(omniShadowCoverage(new THREE.Vector3(0, 0, -20), 2, squareCamera())).toBeCloseTo(0.1, 9);
  });

  it('measures an orthogonal camera in world units, at any depth', () => {
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, NEAR, 100);
    camera.updateMatrixWorld();
    // A diameter of 2 over half extents of 5 and 5.
    expect(omniShadowCoverage(new THREE.Vector3(3, 1, -40), 1, camera)).toBeCloseTo(0.2, 9);
  });

  it('moves a point nearer than the near plane onto it, as Godot does (edge case)', () => {
    // Both points take z = -NEAR and already lie on the plane, so the range stays unprojected.
    expect(omniShadowCoverage(new THREE.Vector3(0, 0, 0), 1, squareCamera())).toBeCloseTo(1 / NEAR, 6);
  });

  it('is NaN for a non-finite range (error case)', () => {
    expect(omniShadowCoverage(new THREE.Vector3(0, 0, -10), Number.NaN, squareCamera())).toBeNaN();
  });

  it('leaves the caller’s position where it was (edge case)', () => {
    const position = new THREE.Vector3(0, 0, 0);
    omniShadowCoverage(position, 1, squareCamera());
    expect(position.toArray()).toEqual([0, 0, 0]);
  });

  it('measures each call alone, whatever the call before it measured', () => {
    omniShadowCoverage(new THREE.Vector3(0, 0, 0), 1, squareCamera());
    expect(omniShadowCoverage(new THREE.Vector3(0, 0, -10), 2, squareCamera())).toBeCloseTo(0.2, 9);
  });
});

describe('spotShadowCoverage', () => {
  const forward = new THREE.Vector3(0, 0, -1);

  it('measures the radius of the cone base, one range away at the cone edge', () => {
    const angle = Math.PI / 6;
    const baseDepth = 5 + 5 * Math.cos(angle);
    const expected = (2 * 5 * Math.sin(angle)) / baseDepth / 2;
    const coverage = spotShadowCoverage(new THREE.Vector3(0, 0, -5), forward, 5, angle, squareCamera());
    expect(coverage).toBeCloseTo(expected, 9);
  });

  it('is zero for a cone with no width (edge case)', () => {
    expect(spotShadowCoverage(new THREE.Vector3(0, 0, -5), forward, 5, 0, squareCamera())).toBeCloseTo(0, 12);
  });

  it('is NaN for a non-finite angle (error case)', () => {
    expect(spotShadowCoverage(new THREE.Vector3(0, 0, -5), forward, 5, Number.NaN, squareCamera())).toBeNaN();
  });
});
