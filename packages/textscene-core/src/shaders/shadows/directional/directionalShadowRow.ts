import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { DirectionalShadow } from '../../spatial/directionalLights.js';
import { blendsSplits } from '../../../godot/rendering/lights/directionalShadow.js';
import { readDirectionalShadowDeclaration } from './declaration.js';
import { splitSunOf, type SplitSunLight } from './splitSun.js';
import { NO_SHADOW_FADE } from './splitShadow.js';

/** Ends past any view depth, as Godot's smoothstep needs ends that differ (`light_storage.cpp:753`). */
const FADES_NOTHING = { from: 0.999e30, to: 1e30 };

// The split shadow owns four slots for its lifetime. Refill them after each fit.
const rowOf = perObject((shadow: SplitSunLight['shadow']) => ({
  opacity: 0,
  softShadowScale: 0,
  softShadowAngle: 0,
  blendSplits: false,
  fade: FADES_NOTHING,
  splitEnds: [] as number[],
  depthBiases: [] as number[],
  normalBiases: [] as number[],
  transmittanceBiases: [] as number[],
  rangeBegins: [] as number[],
  zRanges: [] as number[],
  splitMatrix: shadow.getMatrix.bind(shadow),
}));

/**
 * The split sun's own slots and matrices, so a draw reads what its render's shadow pass wrote, or null.
 * @perFrame
 */
export function directionalShadowOf(light: THREE.DirectionalLight): DirectionalShadow | null {
  const sun = splitSunOf(light);
  const declaration = readDirectionalShadowDeclaration(light);
  if (!sun || !declaration) return null;
  const { shadow } = sun;
  const row = rowOf(shadow);
  row.opacity = shadow.intensity;
  row.softShadowScale = declaration.filterRadius;
  row.softShadowAngle = shadow.softShadowAngle;
  row.blendSplits = blendsSplits(declaration.splitCount, declaration.blendSplits);
  row.fade = shadow.fade === NO_SHADOW_FADE ? FADES_NOTHING : shadow.fade;
  shadow.zRanges.toArray(row.zRanges);
  shadow.depthBiases.toArray(row.depthBiases);
  shadow.godotRangeBegins.toArray(row.rangeBegins);
  for (let i = 0; i < shadow._cascadeData.length; i++) {
    const split = shadow._cascadeData[i]!;
    row.splitEnds[i] = split.x;
    row.normalBiases[i] = split.z;
    row.transmittanceBiases[i] = row.zRanges[i]! * declaration.transmittanceBias;
  }
  return row;
}
