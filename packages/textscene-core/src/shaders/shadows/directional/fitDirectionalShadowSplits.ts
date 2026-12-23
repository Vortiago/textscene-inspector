import type { Frustum } from 'three';
import {
  blendsSplits,
  directionalShadowFade,
  directionalShadowSplitDistances,
  directionalShadowSplitEnds,
  directionalShadowSplitRange,
  directionalShadowSplitTextureSize,
  type DirectionalShadowAtlasRect,
  type DirectionalShadowFade,
} from '../../../godot/rendering/lights/directionalShadow.js';
import {
  DirectionalShadowBoxFitter,
  viewSlice,
  type DirectionalShadowBox,
  type DirectionalShadowFitInput,
  type LightAxes,
} from './fitDirectionalShadowBox.js';

export interface DirectionalShadowSplitFitInput extends Omit<DirectionalShadowFitInput, 'shadowMapSize'> {
  /** The light's share of Godot's atlas. Each split counts its texels against its own part of it. */
  lightRect: DirectionalShadowAtlasRect;
}

interface SplitSlot {
  splitEnd: number;
  box: DirectionalShadowBox;
}

export interface DirectionalShadowSplits {
  /** One box per drawn split, nearest first. */
  boxes: DirectionalShadowBox[];
  /** The light's fade over the far end of its last split (`light_storage.cpp:752-754`). */
  fade: DirectionalShadowFade;
  /** Always four: a light with two splits repeats its last split in the slots past it. */
  slots: SplitSlot[];
}

/**
 * Null when a split gets no finite box. The caller then leaves the light's shadow as it is.
 * @perFrame
 */
export function fitDirectionalShadowSplits(
  input: DirectionalShadowSplitFitInput,
  casters?: { axes: LightAxes; planes: readonly Frustum[] }
): DirectionalShadowSplits | null {
  const { declaration } = input;
  const { splitCount } = declaration;
  const blends = blendsSplits(splitCount, declaration.blendSplits);
  const distances = directionalShadowSplitDistances(viewSlice(input), splitCount, declaration.splitOffsets);
  const fitter = new DirectionalShadowBoxFitter(
    {
      camera: input.camera,
      lightPosition: input.lightPosition,
      targetPosition: input.targetPosition,
      up: input.up,
      declaration,
      shadowMapSize: directionalShadowSplitTextureSize(splitCount, input.lightRect),
    },
    casters?.axes
  );

  const boxes: DirectionalShadowBox[] = [];
  for (let split = 0; split < splitCount; split++) {
    const box = fitter.fit(directionalShadowSplitRange(distances, split, blends), casters?.planes[split]);
    if (!box) return null;
    boxes.push(box);
  }

  const splitEnds = directionalShadowSplitEnds(distances, splitCount);
  const slots: SplitSlot[] = [];
  for (let slot = 0; slot < splitEnds.length; slot++) {
    slots.push({ splitEnd: splitEnds[slot]!, box: boxes[Math.min(slot, splitCount - 1)]! });
  }
  return {
    boxes,
    fade: directionalShadowFade(distances[splitCount]!, declaration.fadeStart),
    slots,
  };
}
