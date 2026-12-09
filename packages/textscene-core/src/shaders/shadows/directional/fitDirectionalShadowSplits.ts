/**
 * The boxes of a directional light that draws Godot's parallel splits, fitted to the viewing
 * camera split by split as `_light_instance_setup_directional_shadow` fits them
 * (`renderer_scene_cull.cpp:2168-2353`), and the per-split values the shader reads. Pure: it reads
 * THREE maths and writes nothing.
 */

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
} from './fitDirectionalShadowBox.js';

export interface DirectionalShadowSplitFitInput extends Omit<DirectionalShadowFitInput, 'shadowMapSize'> {
  /** The light's share of Godot's atlas. Each split counts its texels against its own part of it. */
  lightRect: DirectionalShadowAtlasRect;
}

/**
 * The blend start of a slot that does not blend into the next split. A real blend start is negative
 * for a negative split offset, which Godot's setter keeps, so the marker sits far below any depth.
 */
export const NO_BLEND = -1e30;

/**
 * One slot of the shader's per-split data, `sunShadowCascade[slot]`. The split end is Godot's
 * `shadow_split_offsets[slot]`, the depth bias is in normalised depth of the split's own box, and
 * the normal bias is in world units. The last drawn split never blends, and the lookup never reads
 * slot 3's blend start.
 */
export type SplitSlot = [splitEnd: number, depthBias: number, normalBias: number, blendStart: number];

export interface DirectionalShadowSplits {
  /** One box per drawn split, nearest first. */
  boxes: DirectionalShadowBox[];
  /**
   * The light's fade, over the far end of its last split (`light_storage.cpp:752-754`). The shader
   * applies it to whichever split a fragment samples.
   */
  fade: DirectionalShadowFade;
  /** Always four: a light with two splits repeats its last split in the slots past it. */
  slots: SplitSlot[];
  /**
   * Always four, as `slots` are: Godot's `shadow_range_begin` of each slot, the box's light side in
   * world units, which the blocker search measures from. Godot measures from a receiver its depth
   * bias moved towards the light (`scene_forward_clustered.glsl:2304`, `:2321`), so the range start
   * moves away by that bias.
   */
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
  input: DirectionalShadowSplitFitInput
): DirectionalShadowSplits | null {
  const { declaration } = input;
  const { splitCount } = declaration;
  const blends = blendsSplits(splitCount, declaration.blendSplits);
  const distances = directionalShadowSplitDistances(viewSlice(input), splitCount, declaration.splitOffsets);
  const fitter = new DirectionalShadowBoxFitter({
    camera: input.camera,
    lightPosition: input.lightPosition,
    targetPosition: input.targetPosition,
    up: input.up,
    declaration,
    shadowMapSize: directionalShadowSplitTextureSize(splitCount, input.lightRect),
  });

  const boxes: DirectionalShadowBox[] = [];
  for (let split = 0; split < splitCount; split++) {
    const box = fitter.fit(directionalShadowSplitRange(distances, split, blends));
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
