import * as THREE from 'three';
import type { PositionalShadow } from '../../spatial/positionalLights.js';
import { LIGHT_3D_DEFAULTS, SPOT_LIGHT_3D_DEFAULTS } from '../../../godot/scene/light.js';
import { readPositionalShadowDeclaration } from './declaration.js';
import { AtlasOmniShadow } from './atlasOmniShadow.js';
import { AtlasSpotShadow } from './atlasSpotShadow.js';
import { lightPoseMatrix } from './lightPose.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';
import { isSpotLight } from '../isLight.js';
import { AtlasAreaShadow } from './atlasAreaShadow.js';

/** The atlas rect of a slot `x, y, size` texels, in units of the atlas texture. */
function slotRect(x: number, y: number, size: number): THREE.Vector4 {
  const side = positionalShadowAtlas().width;
  return new THREE.Vector4(x / side, y / side, size / side, size / side);
}

/**
 * The light's shadow in its slot of this render, or nothing for a light without one.
 * @perFrame
 */
export function positionalShadowOf(
  light: THREE.PointLight | THREE.SpotLight | THREE.RectAreaLight
): PositionalShadow | undefined {
  const { shadow } = light as { shadow?: unknown };
  const declaration = readPositionalShadowDeclaration(light);
  const isSlotted =
    shadow instanceof AtlasOmniShadow ||
    shadow instanceof AtlasSpotShadow ||
    shadow instanceof AtlasAreaShadow;
  if (!light.castShadow || !declaration || !isSlotted || !shadow.slot) return undefined;
  const { slot } = shadow;
  const common = {
    opacity: shadow.intensity,
    normalBias: declaration.normalBias,
    bias: declaration.bias ?? (isSpotLight(light) ? SPOT_LIGHT_3D_DEFAULTS : LIGHT_3D_DEFAULTS).shadowBias,
    transmittanceBias: declaration.transmittanceBias ?? LIGHT_3D_DEFAULTS.shadowTransmittanceBias,
    blur: declaration.blur ?? LIGHT_3D_DEFAULTS.shadowBlur,
    qualityRadius: declaration.qualityRadius,
    atlasRect: slotRect(slot.x, slot.y, slot.size),
    slotTexels: slot.size,
  };
  if (shadow instanceof AtlasSpotShadow)
    return Object.assign(common, {
      lightToWorld: shadow.camera.matrixWorld.clone(),
      projection: shadow.camera.projectionMatrix.clone(),
    });
  const omni: PositionalShadow = Object.assign(common, {
    lightToWorld: lightPoseMatrix(light, new THREE.Matrix4()),
  });
  return slot.paraboloidStep ? Object.assign(omni, { paraboloidStep: slot.paraboloidStep }) : omni;
}
