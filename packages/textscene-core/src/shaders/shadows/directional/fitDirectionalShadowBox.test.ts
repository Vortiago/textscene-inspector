/**
 * The fit is checked through three's own shadow matrices: a box is right when
 * `LightShadow.updateMatrices` maps what it must cover into the map's unit cube.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  DirectionalShadowBoxFitter,
  isViewingCamera,
  viewSlice,
  DirectionalShadowBox,
  type DirectionalShadowFitInput,
} from './fitDirectionalShadowBox';
import type { DirectionalShadowSlice } from '../../../godot/rendering/lights/directionalShadow';
import { cameraSliceCorners } from './fitDirectionalShadowBox.testkit';

const MAP_SIZE = 2048;

function destination(): DirectionalShadowBox {
  return new DirectionalShadowBox(new Float64Array(DirectionalShadowBox.size));
}

/** The box over `depths`, for a light that draws one box. */
function fitDirectionalShadowBox(
  input: DirectionalShadowFitInput,
  depths: DirectionalShadowSlice
): DirectionalShadowBox | null {
  return new DirectionalShadowBoxFitter(input).fit(depths, destination());
}
/** The sun's travel direction: down and away, as in most outdoor scenes. */
const SUN_DIRECTION = new THREE.Vector3(-0.4, -0.8, -0.45).normalize();
/** Float slack for a point that sits on a box face. */
const FACE_TOLERANCE = 1e-9;

/** The split and atlas fields of an orthogonal light, which the single box never reads. */
const ONE_SPLIT = { splitCount: 1, splitOffsets: [0.1, 0.2, 0.5], blendSplits: false, sharesAtlas: true };

function declaring(maxDistance: number, pancakeSize = 20): DirectionalShadowFitInput['declaration'] {
  return {
    maxDistance,
    pancakeSize,
    flattensNearCasters: true,
    fadeStart: 0.8,
    depthBias: 0,
    casterBias: 0,
    normalBias: 2,
    transmittanceBias: 0,
    filterRadius: 2,
    softShadowAngle: 0,
    drawsSoftShadow: false,
    ...ONE_SPLIT,
  };
}

function perspectiveCamera(far = 4000): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, far);
  camera.position.set(5.5, 25, 90);
  camera.lookAt(5.5, 12, 0);
  camera.updateMatrixWorld();
  return camera;
}

function sunAt(position: THREE.Vector3): Pick<DirectionalShadowFitInput, 'lightPosition' | 'targetPosition'> {
  return { lightPosition: position, targetPosition: position.clone().add(SUN_DIRECTION) };
}

function fitInput(overrides: Partial<DirectionalShadowFitInput> = {}): DirectionalShadowFitInput {
  return {
    camera: perspectiveCamera(),
    ...sunAt(new THREE.Vector3(11, 12.3, -31)),
    up: new THREE.Vector3(0, 1, 0),
    declaration: {
      maxDistance: 80,
      pancakeSize: 20,
      flattensNearCasters: true,
      fadeStart: 0.8,
      depthBias: -0.0003,
      casterBias: 0,
      normalBias: 2,
      transmittanceBias: 0,
      filterRadius: 2,
      softShadowAngle: 0,
      drawsSoftShadow: false,
      ...ONE_SPLIT,
    },
    shadowMapSize: MAP_SIZE,
    ...overrides,
  };
}

/** The box over the whole view slice, as a light that draws one box fits it. */
function fit(overrides: Partial<DirectionalShadowFitInput> = {}): DirectionalShadowBox {
  const input = fitInput(overrides);
  const box = fitDirectionalShadowBox(input, viewSlice(input, { near: 0, far: 0 }));
  if (!box) throw new Error('expected a finite shadow box, got null');
  return box;
}

/** three's world-to-map matrix for a light carrying `box`, as the shadow pass builds it. */
function shadowMatrix(input: DirectionalShadowFitInput, box: DirectionalShadowBox): THREE.Matrix4 {
  const light = new THREE.DirectionalLight();
  light.position.copy(input.lightPosition);
  light.target.position.copy(input.targetPosition);
  light.shadow.camera.up.copy(input.up);
  Object.assign(light.shadow.camera, {
    left: box.left,
    right: box.right,
    top: box.top,
    bottom: box.bottom,
    near: box.near,
    far: box.far,
  });
  light.shadow.camera.updateProjectionMatrix();
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  return light.shadow.matrix;
}

/** The point in map space: x and y are texture coordinates, z is depth, all in [0, 1] inside. */
function inMap(matrix: THREE.Matrix4, point: THREE.Vector3): THREE.Vector3 {
  return point.clone().applyMatrix4(matrix);
}

function isInsideMap(mapped: THREE.Vector3): boolean {
  return [mapped.x, mapped.y, mapped.z].every(
    (value) => value >= -FACE_TOLERANCE && value <= 1 + FACE_TOLERANCE
  );
}

function sliceCorners(input: DirectionalShadowFitInput, far: number): THREE.Vector3[] {
  return cameraSliceCorners(input.camera, input.camera.near, far);
}

describe('fitDirectionalShadowBox', () => {
  it('covers every corner of the camera slice up to the max distance', () => {
    const input = fitInput();
    const matrix = shadowMatrix(input, fit());
    for (const corner of sliceCorners(input, 80)) {
      expect(isInsideMap(inMap(matrix, corner))).toBe(true);
    }
  });

  it('puts the same box in the world wherever the light node stands', () => {
    const near = fitInput(sunAt(new THREE.Vector3(0, 0, 0)));
    const far = fitInput(sunAt(new THREE.Vector3(300, -40, 900)));
    const a = shadowMatrix(near, fit(near)).elements;
    const b = shadowMatrix(far, fit(far)).elements;
    a.forEach((value, i) => expect(value).toBeCloseTo(b[i]!, 6));
  });

  it('fits the slice that ends at the max distance, not at the camera far plane', () => {
    const clamped = fit({ camera: perspectiveCamera(4000), declaration: declaring(80) });
    const cameraAt80 = fit({ camera: perspectiveCamera(80), declaration: declaring(0) });
    expect(clamped.right - clamped.left).toBeCloseTo(cameraAt80.right - cameraAt80.left, 9);
  });

  it('keeps the camera far plane when it is nearer than the max distance', () => {
    const short = fit({ camera: perspectiveCamera(50), declaration: declaring(80) });
    const unclamped = fit({ camera: perspectiveCamera(50), declaration: declaring(0) });
    expect(short).toEqual(unclamped);
  });

  it('ignores the max distance for an orthogonal camera', () => {
    const ortho = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.05, 300);
    ortho.position.set(0, 20, 40);
    ortho.lookAt(0, 0, 0);
    ortho.updateMatrixWorld();
    const withMax = fit({ camera: ortho, declaration: declaring(80) });
    const withoutMax = fit({ camera: ortho, declaration: declaring(0) });
    expect(withMax).toEqual(withoutMax);
  });

  it('fits a light that points straight down, parallel to the shadow camera up (edge case)', () => {
    const position = new THREE.Vector3(0, 10, 0);
    const input = fitInput({ lightPosition: position, targetPosition: new THREE.Vector3(0, 0, 0) });
    const box = fit(input);
    const matrix = shadowMatrix(input, box);
    for (const corner of sliceCorners(input, 80)) {
      expect(isInsideMap(inMap(matrix, corner))).toBe(true);
    }
  });

  it('puts the near side at Godot’s range start, one radius plus the pancake from the centre', () => {
    const box = fit();
    // The box is one diameter wide, so its depth is the diameter and the pancake.
    expect([box.far - box.near, box.zRange]).toEqual([box.right - box.left + 20, box.far - box.near]);
  });

  it('turns the declared depth bias into world units over the depth of the box', () => {
    const box = fit();
    expect(box.depthBias).toBeCloseTo(0.0003 * (box.far - box.near), 12);
  });

  it('spans the sphere’s diameter alone when the pancake size is zero (edge case)', () => {
    const box = fit({ declaration: { ...declaring(80, 0), depthBias: -0.0003 } });
    expect(box.far - box.near).toBeCloseTo(box.right - box.left, 0);
  });

  it('turns the normal bias from texels into world units', () => {
    const box = fit();
    const texel = (box.right - box.left) / MAP_SIZE;
    // Snapping moves each edge by at most half a step, two texels over the map.
    expect(box.normalBias / 2).toBeCloseTo(texel, 2);
  });

  it('answers null for a camera whose projection cannot be inverted (error case)', () => {
    const camera = perspectiveCamera();
    camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    const input = fitInput({ camera });
    expect(fitDirectionalShadowBox(input, viewSlice(input, { near: 0, far: 0 }))).toBeNull();
  });
});

describe('fitDirectionalShadowBox over given depths', () => {
  it('covers every corner of the depths it is given', () => {
    const input = fitInput();
    const box = fitDirectionalShadowBox(input, { near: 20, far: 40 })!;
    const matrix = shadowMatrix(input, box);
    for (const corner of cameraSliceCorners(input.camera, 20, 40)) {
      expect(isInsideMap(inMap(matrix, corner))).toBe(true);
    }
  });

  it('fits a narrower box to a near part of the slice than to the whole', () => {
    const near = fitDirectionalShadowBox(fitInput(), { near: 0.05, far: 8 })!;
    expect((near.right - near.left) * 4).toBeLessThan(fit().right - fit().left);
  });

  it('answers null for depths that are not finite (error case)', () => {
    expect(fitDirectionalShadowBox(fitInput(), { near: 0.05, far: Number.NaN })).toBeNull();
  });
});

describe('viewSlice', () => {
  it('ends at the max distance for a perspective camera', () => {
    expect(viewSlice(fitInput(), { near: 0, far: 0 })).toEqual({ near: 0.05, far: 80 });
  });

  it('ends at the camera far plane for a max distance of zero (edge case)', () => {
    const input = fitInput({ declaration: declaring(0) });
    expect(viewSlice(input, { near: 0, far: 0 })).toEqual({ near: 0.05, far: 4000 });
  });

  it('keeps the far end past the near end for a camera with an empty range (error case)', () => {
    const slice = viewSlice(fitInput({ camera: perspectiveCamera(0.01) }), { near: 0, far: 0 });
    expect(slice.far).toBeCloseTo(0.051, 9);
    expect(slice.near).toBe(0.05);
  });
});

describe('DirectionalShadowBoxFitter', () => {
  it('updates every ray when the same camera changes its lens', () => {
    const camera = perspectiveCamera();
    const input = fitInput({ camera });
    const fitter = new DirectionalShadowBoxFitter(input);
    const depths = { near: 0.05, far: 8 };
    const first = fitter.fit(depths, destination());
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    fitter.prepare();
    const after = fitter.fit(depths, destination());
    expect(after).not.toEqual(first);
    expect(after).toEqual(fitDirectionalShadowBox(input, depths));
  });

  it('fits each depth range as a single box fit of that range does', () => {
    const input = fitInput();
    const fitter = new DirectionalShadowBoxFitter(input);
    for (const depths of [
      viewSlice(input, { near: 0, far: 0 }),
      { near: 0.05, far: 8 },
      { near: 20, far: 40 },
    ]) {
      expect(fitter.fit(depths, destination())).toEqual(fitDirectionalShadowBox(input, depths));
    }
  });

  it('answers null for every range of a camera whose projection cannot be inverted (error case)', () => {
    const camera = perspectiveCamera();
    camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    const fitter = new DirectionalShadowBoxFitter(fitInput({ camera }));
    expect(fitter.fit({ near: 0.05, far: 8 }, destination())).toBeNull();
    expect(fitter.fit({ near: 20, far: 40 }, destination())).toBeNull();
  });
});

describe('isViewingCamera', () => {
  it('accepts a perspective camera', () => {
    expect(isViewingCamera(new THREE.PerspectiveCamera())).toBe(true);
  });

  it('accepts an orthographic camera (edge case)', () => {
    expect(isViewingCamera(new THREE.OrthographicCamera())).toBe(true);
  });

  it('refuses a bare camera, which has no depth range (error case)', () => {
    expect(isViewingCamera(new THREE.Camera())).toBe(false);
  });
});

/** The padded radius of the sphere round the whole view slice, as Godot fits it. */
function sliceSphere(input: DirectionalShadowFitInput): { centre: THREE.Vector3; radius: number } {
  const slice = viewSlice(input, { near: 0, far: 0 });
  const corners = cameraSliceCorners(input.camera, slice.near, slice.far);
  const centre = corners.reduce((sum, corner) => sum.add(corner), new THREE.Vector3()).divideScalar(8);
  const radius =
    Math.max(...corners.map((corner) => corner.distanceTo(centre))) * (MAP_SIZE / (MAP_SIZE - 2));
  return { centre, radius };
}

describe('a light with an angular distance', () => {
  it('widens each side of the box by the angle over the depth range (renderer_scene_cull.cpp:2286-2299)', () => {
    const input = fitInput();
    const angle = 0.05;
    const box = fit({ declaration: { ...input.declaration, softShadowAngle: angle } });
    const { radius } = sliceSphere(input);
    const halfWidth = radius + angle * (2 * radius + input.declaration.pancakeSize);
    const step = (halfWidth * 4) / MAP_SIZE;
    expect(Math.abs(box.right - box.left - 2 * halfWidth)).toBeLessThanOrEqual(step);
  });

  it('keeps the box of a light without one (edge case)', () => {
    const input = fitInput();
    expect(fit({ declaration: { ...input.declaration, softShadowAngle: 0 } })).toEqual(fit());
  });

  it('keeps the texel size of the normal bias, which the expansion leaves out (error case)', () => {
    const input = fitInput();
    expect(fit({ declaration: { ...input.declaration, softShadowAngle: 0.05 } }).normalBias).toBe(
      fit().normalBias
    );
  });
});

describe('the range start', () => {
  it('is the light side of the split sphere, along the light, plus the pancake (renderer_scene_cull.cpp:2327)', () => {
    const input = fitInput();
    const { centre, radius } = sliceSphere(input);
    const towardsLight = SUN_DIRECTION.clone().negate();
    expect(fit().rangeBegin).toBeCloseTo(towardsLight.dot(centre) + radius + 20, 6);
  });
});
