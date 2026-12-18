import type * as THREE from 'three';
import { passCastNow, type ShadowCast } from '../pipeline/shadowCasters.js';
import { CUBE_FACE_CAST } from './positional/atlasDepthKinds.js';
import { AtlasOmniShadow } from './positional/atlasOmniShadow.js';

/** @perFrame */
const isDistance = (depth: THREE.Material): depth is THREE.MeshDistanceMaterial =>
  (depth as THREE.MeshDistanceMaterial).isMeshDistanceMaterial === true;

/** `shadowCasterOf`, `surfaceCasterOf` or `runCasterOf`: which surfaces draw with a caster of their own. */
export type CasterLookup = (material: THREE.Material, cast: ShadowCast) => THREE.Material | null;

/**
 * Null where `depthMaterial` draws the caster itself.
 * @perFrame
 */
export function transpiledCasterOf(
  renderer: THREE.WebGLRenderer,
  material: THREE.Material,
  depthMaterial: THREE.Material,
  casterOf: CasterLookup
): THREE.Material | null {
  const cast = passCastNow() ?? cubeFaceCast(renderer, depthMaterial);
  const caster = cast && casterOf(material, cast);
  if (caster) caster.side = depthMaterial.side;
  return caster ?? null;
}

/** An omni light's cube face, which the atlas copies: three draws it with its distance material. */
function cubeFaceCast(renderer: THREE.WebGLRenderer, depth: THREE.Material): ShadowCast | null {
  if (!isDistance(depth)) return null;
  return (lightState(renderer, depth).light as THREE.PointLight | undefined)?.shadow instanceof
    AtlasOmniShadow
    ? CUBE_FACE_CAST
    : null;
}

/**
 * The renderer's state for a distance material, which three types as unknown.
 * @perFrame
 */
function lightState(renderer: THREE.WebGLRenderer, material: THREE.Material): { light?: THREE.Light } {
  return renderer.properties.get(material) as { light?: THREE.Light };
}
