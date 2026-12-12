import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { DirectionalShadow } from '../../spatial/directionalLights.js';
import { blendsSplits } from '../../../godot/rendering/lights/directionalShadow.js';
import { readDirectionalShadowDeclaration } from './declaration.js';
import { splitSunOf, type SplitSunLight } from './splitSun.js';
import { NO_SHADOW_FADE } from './splitShadow.js';

/** Ends past any view depth, as Godot's smoothstep needs ends that differ (`light_storage.cpp:753`). */
const FADES_NOTHING = { from: 0.999e30, to: 1e30 };

/** The shadow's matrix reader, kept so a draw reuses it. */
const splitMatrixOf = perObject((shadow: SplitSunLight['shadow']) => shadow.getMatrix.bind(shadow));

/**
 * The split sun's own slots and matrices, so a draw reads what its render's shadow pass wrote, or null.
 * @perFrame
 */
export function directionalShadowOf(light: THREE.DirectionalLight): DirectionalShadow | null {
  const sun = splitSunOf(light);
  const declaration = readDirectionalShadowDeclaration(light);
  if (!sun || !declaration) return null;
  const { shadow } = sun;
  const slots = shadow._cascadeData;
  const zRanges = shadow.zRanges.toArray();
  return {
    opacity: shadow.intensity,
    softShadowScale: declaration.filterRadius,
    softShadowAngle: shadow.softShadowAngle,
    blendSplits: blendsSplits(declaration.splitCount, declaration.blendSplits),
    fade: shadow.fade === NO_SHADOW_FADE ? FADES_NOTHING : shadow.fade,
    splitEnds: lanesOf(slots, 'x'),
    depthBiases: shadow.depthBiases.toArray(),
    normalBiases: lanesOf(slots, 'z'),
    transmittanceBiases: scaledBy(zRanges, declaration.transmittanceBias),
    rangeBegins: shadow.godotRangeBegins.toArray(),
    zRanges,
    splitMatrix: splitMatrixOf(shadow),
  };
}

/** @perFrame */
function lanesOf(slots: readonly THREE.Vector4[], lane: 'x' | 'z'): number[] {
  const lanes: number[] = [];
  for (let index = 0; index < slots.length; index++) lanes.push(slots[index]![lane]);
  return lanes;
}

/** @perFrame */
function scaledBy(values: readonly number[], factor: number): number[] {
  const scaled: number[] = [];
  for (let index = 0; index < values.length; index++) scaled.push(values[index]! * factor);
  return scaled;
}
