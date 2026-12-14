import type { Frustum } from 'three';
import {
  blendsSplits,
  directionalShadowBlendStart,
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

// A real blend start is negative for a negative split offset, so the marker sits far below any depth.
const NO_BLEND = -1e30;

/** One slot of `sunShadowCascade[slot]`: a normalised depth bias, and a normal bias in world units. */
export type SplitSlot = [splitEnd: number, depthBias: number, normalBias: number, blendStart: number];

export interface DirectionalShadowSplits {
  /** One box per drawn split, nearest first. */
  boxes: DirectionalShadowBox[];
  /** The light's fade over the far end of its last split (`light_storage.cpp:752-754`). */
  fade: DirectionalShadowFade;
  /** Always four: a light with two splits repeats its last split in the slots past it. */
  slots: SplitSlot[];
  /** Four: `shadow_range_begin` per slot, moved by the depth bias (`scene_forward_clustered.glsl:2304`). */
  rangeBegins: number[];
  /** Godot's `shadow_bias` of each of the four slots, in world units (`light_storage.cpp:723`). */
  depthBiases: number[];
  /** Always four: each slot box's light side along the light's +Z, as Godot's template reads it. */
  godotRangeBegins: number[];
  /** Always four: each slot box's depth from its light side to its far side, Godot's `farplane`. */
  zRanges: number[];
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

  const lastSplit = splitCount - 1;
  const splitEnds = directionalShadowSplitEnds(distances, splitCount);
  const slots: SplitSlot[] = [];
  const rangeBegins: number[] = [];
  const depthBiases: number[] = [];
  const godotRangeBegins: number[] = [];
  const zRanges: number[] = [];
  for (let slot = 0; slot < splitEnds.length; slot++) {
    const box = boxes[Math.min(slot, lastSplit)]!;
    const blendStart = blends && slot < lastSplit ? directionalShadowBlendStart(splitEnds[slot]!) : NO_BLEND;
    slots.push([splitEnds[slot]!, box.bias, box.normalBias, blendStart]);
    rangeBegins.push(box.rangeBegin - godotDepthBias(box));
    depthBiases.push(godotDepthBias(box));
    godotRangeBegins.push(box.rangeBegin);
    zRanges.push(box.zRange);
  }
  return {
    boxes,
    fade: directionalShadowFade(distances[splitCount]!, declaration.fadeStart),
    slots,
    rangeBegins,
    depthBiases,
    godotRangeBegins,
    zRanges,
  };
}

/**
 * The box's bias is negated into its own normalised depth, so its depth range gives Godot's back.
 * @perFrame
 */
function godotDepthBias(box: DirectionalShadowBox): number {
  return -box.bias * (box.far - box.near);
}
