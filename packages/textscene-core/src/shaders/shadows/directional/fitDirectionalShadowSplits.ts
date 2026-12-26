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

export class DirectionalShadowSplits {
  private readonly storage = new Float64Array(ENDS_END + SLOTS + 1);
  readonly boxes = Array.from(
    { length: SLOTS },
    (_, index) => new DirectionalShadowBox(this.storage.subarray(index * BOX_SIZE, (index + 1) * BOX_SIZE))
  );
  readonly planes = Array.from({ length: SLOTS }, () => new Frustum());
  readonly ends = this.storage.subarray(BOX_END, ENDS_END);
  readonly distances = this.storage.subarray(ENDS_END);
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

/** @perFrame */
export function fitDirectionalShadowSplits(
  target: DirectionalShadowSplits,
  lightRect: DirectionalShadowAtlasRect
): boolean {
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
  return true;
}
