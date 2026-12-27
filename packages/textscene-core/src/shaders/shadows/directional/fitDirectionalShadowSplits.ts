import { Frustum } from 'three';
import {
  blendsSplits,
  DIRECTIONAL_SHADOW_MAX_SPLITS,
  directionalShadowFade,
  directionalShadowSplitDistances,
  directionalShadowSplitEnds,
  directionalShadowSplitRange,
  directionalShadowSplitTextureSize,
  type DirectionalShadowAtlasRect,
} from '../../../godot/rendering/lights/directionalShadow.js';
import {
  DirectionalShadowBox,
  DirectionalShadowBoxFitter,
  viewSlice,
  type DirectionalShadowFitInput,
} from './fitDirectionalShadowBox.js';

const SLOTS = DIRECTIONAL_SHADOW_MAX_SPLITS;
const BOX_SIZE = DirectionalShadowBox.size;
const BOX_END = SLOTS * BOX_SIZE;
const ENDS_END = BOX_END + SLOTS;
const DISTANCES_END = ENDS_END + SLOTS + 1;

// Camera matrices, light vectors, camera settings, atlas extents and declaration values.
const INPUT_COUNT = 3 * 16 + 3 * 3 + 3 + 2 + 11;
// needsFit overwrites the active prefix on each call and keeps the previous inputs on the split set.
const inputs = new Float64Array(INPUT_COUNT);

export class DirectionalShadowSplits {
  private readonly storage = new Float64Array(DISTANCES_END + INPUT_COUNT);
  readonly boxes = Array.from(
    { length: SLOTS },
    (_, index) => new DirectionalShadowBox(this.storage.subarray(index * BOX_SIZE, (index + 1) * BOX_SIZE))
  );
  readonly planes = Array.from({ length: SLOTS }, () => new Frustum());
  readonly ends = this.storage.subarray(BOX_END, ENDS_END);
  readonly distances = this.storage.subarray(ENDS_END, DISTANCES_END);
  readonly fittedInputs = this.storage.subarray(DISTANCES_END);
  valid = false;
  readonly depths = { near: 0, far: 0 };
  readonly fade = { from: 0, to: 0 };
  readonly fitter: DirectionalShadowBoxFitter;

  constructor(readonly input: DirectionalShadowFitInput) {
    this.fitter = new DirectionalShadowBoxFitter(input);
  }

  /** light_storage.cpp:704-711 */
  box(slot: number): DirectionalShadowBox {
    return this.boxes[Math.min(slot, this.input.declaration.splitCount - 1)]!;
  }
}

/**
 * Record the inputs before the fit writes any box. One invalid split invalidates all previous boxes.
 * @perFrame
 */
function needsFit(target: DirectionalShadowSplits, lightRect: DirectionalShadowAtlasRect): boolean {
  const { camera, lightPosition, targetPosition, up, declaration } = target.input;
  inputs.set(camera.matrixWorld.elements, 0);
  inputs.set(camera.projectionMatrix.elements, 16);
  inputs.set(camera.projectionMatrixInverse.elements, 32);
  lightPosition.toArray(inputs, 48);
  targetPosition.toArray(inputs, 51);
  up.toArray(inputs, 54);
  let next = 57;
  inputs[next++] = camera.near;
  inputs[next++] = camera.far;
  inputs[next++] = Number(camera.isOrthographicCamera === true);
  inputs[next++] = lightRect.width;
  inputs[next++] = lightRect.height;
  inputs[next++] = declaration.maxDistance;
  inputs[next++] = declaration.splitCount;
  inputs[next++] = Number(declaration.blendSplits);
  for (let split = 1; split < declaration.splitCount; split++) {
    inputs[next++] = declaration.splitOffsets[split - 1] ?? 0;
  }
  inputs[next++] = declaration.pancakeSize;
  inputs[next++] = declaration.softShadowAngle;
  inputs[next++] = declaration.depthBias;
  inputs[next++] = declaration.normalBias;
  inputs[next++] = declaration.fadeStart;

  const previous = target.fittedInputs;
  let current = target.valid;
  for (let index = 0; current && index < next; index++) current = Object.is(inputs[index], previous[index]);
  if (current) return false;
  previous.set(inputs);
  target.valid = false;
  return true;
}

/** @perFrame */
export function fitDirectionalShadowSplits(
  target: DirectionalShadowSplits,
  lightRect: DirectionalShadowAtlasRect
): boolean {
  if (!needsFit(target, lightRect)) return true;
  const { input, fitter, distances, depths } = target;
  const { declaration } = input;
  const { splitCount } = declaration;
  const blends = blendsSplits(splitCount, declaration.blendSplits);
  input.shadowMapSize = directionalShadowSplitTextureSize(splitCount, lightRect);
  directionalShadowSplitDistances(viewSlice(input, depths), splitCount, declaration.splitOffsets, distances);
  fitter.prepare();
  for (let split = 0; split < splitCount; split++) {
    directionalShadowSplitRange(distances, split, blends, depths);
    if (!fitter.fit(depths, target.boxes[split]!, target.planes[split])) return false;
  }
  directionalShadowSplitEnds(distances, splitCount, target.ends);
  directionalShadowFade(distances[splitCount]!, declaration.fadeStart, target.fade);
  target.valid = true;
  return true;
}
