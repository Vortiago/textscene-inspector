/**
 * Each split's box is checked through three's own shadow matrices, as `fitDirectionalShadowBox.test.ts`
 * checks the single box: a box is right when `LightShadow.updateMatrices` maps its slice into the
 * map's unit cube.
 */
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import type { DirectionalShadowBox, DirectionalShadowFitInput } from './fitDirectionalShadowBox';
import { cameraSliceCorners } from './fitDirectionalShadowBox.testkit';
import { fitDirectionalShadowSplits, DirectionalShadowSplits } from './fitDirectionalShadowSplits';
import type { DirectionalShadowDeclaration } from './declaration';

const ATLAS_SIZE = 4096;
const WHOLE_ATLAS = { x: 0, y: 0, width: ATLAS_SIZE, height: ATLAS_SIZE };
/** The second of two lights' shares: half the atlas's width at its full height. */
const SECOND_OF_TWO = { x: 2048, y: 0, width: 2048, height: ATLAS_SIZE };
const SUN_DIRECTION = new THREE.Vector3(-0.4, -0.8, -0.45).normalize();
const FACE_TOLERANCE = 1e-9;
/** The slice the camera below shows up to the max distance of 80. */
const SPLIT_ENDS = [8.045, 16.04, 40.025, 80];

function declaring(overrides: Partial<DirectionalShadowDeclaration> = {}): DirectionalShadowDeclaration {
  return {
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
    splitCount: 4,
    splitOffsets: [0.1, 0.2, 0.5],
    blendSplits: false,
    sharesAtlas: true,
    ...overrides,
  };
}

function perspectiveCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 4000);
  camera.position.set(5.5, 25, 90);
  camera.lookAt(5.5, 12, 0);
  camera.updateMatrixWorld();
  return camera;
}

interface DirectionalShadowSplitFitInput extends DirectionalShadowFitInput {
  lightRect: typeof WHOLE_ATLAS;
}

function fitInput(declaration = declaring(), lightRect = WHOLE_ATLAS): DirectionalShadowSplitFitInput {
  const lightPosition = new THREE.Vector3(11, 12.3, -31);
  return {
    camera: perspectiveCamera(),
    lightPosition,
    targetPosition: lightPosition.clone().add(SUN_DIRECTION),
    up: new THREE.Vector3(0, 1, 0),
    declaration,
    lightRect,
    shadowMapSize: 0,
  };
}

function fit(input: DirectionalShadowSplitFitInput): DirectionalShadowSplits {
  const splits = new DirectionalShadowSplits(input);
  if (!fitDirectionalShadowSplits(splits, input.lightRect)) throw new Error('expected finite split boxes');
  return splits;
}

/** three's world-to-map matrix for a light carrying `box`, as the shadow pass builds it. */
function shadowMatrix(input: DirectionalShadowSplitFitInput, box: DirectionalShadowBox): THREE.Matrix4 {
  const light = new THREE.DirectionalLight();
  light.position.copy(input.lightPosition);
  light.target.position.copy(input.targetPosition);
  const { left, right, top, bottom, near, far } = box;
  Object.assign(light.shadow.camera, { left, right, top, bottom, near, far });
  light.shadow.camera.updateProjectionMatrix();
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  return light.shadow.matrix;
}

function isInsideMap(matrix: THREE.Matrix4, point: THREE.Vector3): boolean {
  const mapped = point.clone().applyMatrix4(matrix);
  return [mapped.x, mapped.y, mapped.z].every(
    (value) => value >= -FACE_TOLERANCE && value <= 1 + FACE_TOLERANCE
  );
}

function boxWidth(box: DirectionalShadowBox): number {
  return box.right - box.left;
}

function snapshot(splits: DirectionalShadowSplits) {
  const boxes = Array.from(splits.ends, (_, slot) => {
    const { left, right, top, bottom, near, far, depthBias, normalBias, rangeBegin, zRange } =
      splits.box(slot);
    return { left, right, top, bottom, near, far, depthBias, normalBias, rangeBegin, zRange };
  });
  const planes = splits.planes
    .slice(0, splits.input.declaration.splitCount)
    .map((frustum) => frustum.clone());
  return { boxes, planes, ends: Array.from(splits.ends), fade: { ...splits.fade } };
}

const edits: [string, (input: DirectionalShadowSplitFitInput) => void][] = [
  ['the view transform', ({ camera }) => (camera.matrixWorld.elements[12] += 1)],
  ['the lens offset', ({ camera }) => (camera.projectionMatrix.elements[8] += 0.2)],
  ['the inverse projection', ({ camera }) => (camera.projectionMatrixInverse.elements[0] *= 2)],
  ['the near plane', ({ camera }) => (camera.near = 1)],
  ['the far plane', ({ camera }) => (camera.far = 40)],
  ['the camera mode', ({ camera }) => (camera.isOrthographicCamera = true)],
  ['the light position', ({ lightPosition }) => (lightPosition.x += 1)],
  ['the target', ({ targetPosition }) => (targetPosition.y += 1)],
  ['the light roll', ({ up }) => up.set(1, 0, 0)],
  ['the atlas width', (input) => (input.lightRect = { ...WHOLE_ATLAS, width: 8192 })],
  ['the atlas height', (input) => (input.lightRect = { ...WHOLE_ATLAS, height: 8192 })],
  ['the split count', ({ declaration }) => (declaration.splitCount = 2)],
  ['blending', ({ declaration }) => (declaration.blendSplits = true)],
  ['the first offset', ({ declaration }) => (declaration.splitOffsets = [0.15, 0.2, 0.5])],
  ['the second offset', ({ declaration }) => (declaration.splitOffsets = [0.1, 0.25, 0.5])],
  ['the third offset', ({ declaration }) => (declaration.splitOffsets = [0.1, 0.2, 0.6])],
  ['the pancake size', ({ declaration }) => (declaration.pancakeSize = 10)],
  ['the soft shadow angle', ({ declaration }) => (declaration.softShadowAngle = 0.1)],
  ['the depth bias', ({ declaration }) => (declaration.depthBias = 0.1)],
  ['the normal bias', ({ declaration }) => (declaration.normalBias = 3)],
  ['the fade start', ({ declaration }) => (declaration.fadeStart = 0.7)],
];

describe('fitDirectionalShadowSplits', () => {
  it('fits each box once until a camera edit changes the view', () => {
    const input = fitInput();
    const splits = new DirectionalShadowSplits(input);
    const fits = vi.spyOn(splits.fitter, 'fit');
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(fits).toHaveBeenCalledTimes(input.declaration.splitCount);
    input.camera.position.x += 2;
    input.camera.updateMatrixWorld();
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(fits).toHaveBeenCalledTimes(2 * input.declaration.splitCount);
  });

  it.each(edits)('matches a fresh fit after a change to %s', (_, edit) => {
    const input = fitInput();
    const splits = fit(input);
    const before = snapshot(splits);
    edit(input);
    const expected = snapshot(fit({ ...input }));
    expect(expected).not.toEqual(before);
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(snapshot(splits)).toEqual(expected);
  });

  it('rebuilds all boxes after a failed fit, even if the previous inputs return', () => {
    const input = fitInput();
    const splits = fit(input);
    const before = snapshot(splits);
    input.declaration = declaring({ splitOffsets: [0.12, 0.25, Number.NaN] });
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(false);
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(false);
    input.declaration = declaring();
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(snapshot(splits)).toEqual(before);
  });

  it('keeps the sign of a zero depth bias through an edit', () => {
    const input = fitInput(declaring({ depthBias: 0 }));
    const splits = fit(input);
    expect(splits.box(0).depthBias).toBe(-0);
    input.declaration.depthBias = -0;
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    expect(splits.box(0).depthBias).toBe(0);
  });

  it('updates the same boxes when the camera moves', () => {
    const input = fitInput();
    const splits = fit(input);
    const boxes = splits.boxes.slice();
    const far = boxes[0]!.far;
    input.camera.position.z += 20;
    input.camera.updateMatrixWorld();
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    boxes.forEach((box, index) => expect(splits.box(index)).toBe(box));
    expect(splits.box(0).far).not.toBe(far);
  });

  it('rewrites all four split ends when the light’s maximum distance shrinks', () => {
    const input = fitInput();
    const splits = fit(input);
    const { ends } = splits;
    expect(ends[3]).toBe(80);
    input.declaration = declaring({ maxDistance: 40 });
    expect(fitDirectionalShadowSplits(splits, input.lightRect)).toBe(true);
    [4.045, 8.04, 20.025, 40].forEach((depth, slot) => expect(ends[slot]).toBeCloseTo(depth, 9));
  });

  it('covers every corner of each split’s own slice', () => {
    const input = fitInput();
    const { boxes } = fit(input);
    const starts = [0.05, ...SPLIT_ENDS];
    boxes.forEach((box, split) => {
      const matrix = shadowMatrix(input, box);
      for (const corner of cameraSliceCorners(input.camera, starts[split]!, SPLIT_ENDS[split]!)) {
        expect(isInsideMap(matrix, corner)).toBe(true);
      }
    });
  });

  it('gives the nearest split the smallest box', () => {
    const widths = fit(fitInput()).boxes.map(boxWidth);
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    expect(widths[0]! * 4).toBeLessThan(widths[3]!);
  });

  it('counts each of four splits’ texels against a quarter of the atlas', () => {
    const { boxes } = fit(fitInput());
    // Snapping moves each edge by at most half a step, two texels over the split's 2048.
    boxes.forEach((box) => expect(box.normalBias / 2).toBeCloseTo(boxWidth(box) / 2048, 2));
  });

  it('counts each of two splits’ texels against the whole atlas width', () => {
    const { boxes } = fit(fitInput(declaring({ splitCount: 2 })));
    boxes.slice(0, 2).forEach((box) => expect(box.normalBias / 2).toBeCloseTo(boxWidth(box) / ATLAS_SIZE, 2));
  });

  it('counts each of two splits’ texels against half the atlas for one of two lights', () => {
    // `light_storage.cpp:2614-2617`: two splits of a 2048-wide share are 2048 square.
    const { boxes } = fit(fitInput(declaring({ splitCount: 2 }), SECOND_OF_TWO));
    boxes.slice(0, 2).forEach((box) => expect(box.normalBias / 2).toBeCloseTo(boxWidth(box) / 2048, 2));
  });

  it('counts each of four splits’ texels against the taller side for one of two lights (edge case)', () => {
    // Four splits of a 2048 × 4096 share are 1024 × 2048, and the larger side counts.
    const { boxes } = fit(fitInput(declaring(), SECOND_OF_TWO));
    boxes.forEach((box) => expect(box.normalBias / 2).toBeCloseTo(boxWidth(box) / 2048, 2));
  });

  it('gives each split a depth range of its own diameter plus the pancake', () => {
    const { boxes } = fit(fitInput());
    for (const box of boxes) {
      // Godot's range is the split's diameter plus the pancake. The snapped width is that
      // diameter to within a few texels.
      expect(box.far - box.near).toBeCloseTo(boxWidth(box) + 20, 0);
    }
  });

  it('gives each split a depth bias in world units, over the split’s diameter plus the pancake', () => {
    for (const box of fit(fitInput()).boxes) {
      expect(box.depthBias / 0.0003).toBeCloseTo(boxWidth(box) + 20, 0);
    }
  });

  it('writes each split’s far end and box into its slot', () => {
    const splits = fit(fitInput());
    splits.ends.forEach((splitEnd, slot) => {
      expect(splitEnd).toBeCloseTo(SPLIT_ENDS[slot]!, 9);
      expect(splits.box(slot)).toBe(splits.boxes[slot]);
    });
  });

  it('widens each blending split to start where the previous split starts', () => {
    const blended = fit(fitInput(declaring({ blendSplits: true }))).boxes.map(boxWidth);
    const plain = fit(fitInput()).boxes.map(boxWidth);
    expect(blended[0]).toBe(plain[0]);
    expect(blended[2]).toBeGreaterThan(plain[2]!);
  });

  it('fades the shadow out over the far end of the last split', () => {
    const { fade, ends } = fit(fitInput());
    expect(fade.to).toBe(ends[3]);
    expect(fade.to).toBe(80);
    expect(fade.from).toBeCloseTo(64, 12);
  });

  it('fades from the fade start of the last split’s far end, whichever split holds it', () => {
    const { fade, ends } = fit(fitInput(declaring({ fadeStart: 0.1 })));
    // Godot scales the far end itself, not the last split's own range.
    expect(fade.from).toBeCloseTo(8, 12);
    expect(fade.from).toBeLessThan(ends[0]!);
  });

  it('keeps a finite fade for a nan fade start (error case)', () => {
    expect(fit(fitInput(declaring({ fadeStart: Number.NaN }))).fade.from).toBeCloseTo(79.92, 12);
  });

  it('ends a split behind the eye for a negative split offset, which Godot’s setter keeps (edge case)', () => {
    const { ends } = fit(fitInput(declaring({ splitOffsets: [-0.1, 0.2, 0.5] })));
    expect(ends[0]).toBeLessThan(0);
  });

  it('repeats the last of two splits in the slots past it (edge case)', () => {
    const splits = fit(fitInput(declaring({ splitCount: 2, blendSplits: true })));
    expect(splits.ends).toHaveLength(4);
    expect(splits.fade.to).toBe(80);
    expect(splits.ends[1]).toBe(80);
    for (const slot of [2, 3]) {
      expect(splits.ends[slot]).toBe(splits.ends[1]);
      expect(splits.box(slot)).toBe(splits.box(1));
    }
  });

  it('starts each split’s range unmoved by the declared bias', () => {
    const rangeBegins = (depthBias: number) =>
      fit(fitInput(declaring({ depthBias }))).boxes.map((box) => box.rangeBegin);
    expect(rangeBegins(-0.006)).toEqual(rangeBegins(0));
  });

  it('reports failure when a split gets no finite box (error case)', () => {
    const input = fitInput();
    input.camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    expect(fitDirectionalShadowSplits(new DirectionalShadowSplits(input), input.lightRect)).toBe(false);
  });
});
