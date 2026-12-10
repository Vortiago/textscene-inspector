import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { placeholderOf } from '../template/placeholderTextures.js';
import { PackedSpecialisation1Bit } from '../../godot/rendering/sceneSpecialisation.js';
import type { Specialisation } from '../template/specialisation.js';
import { PACKED_1 } from './multiMesh.js';
import type { PositionalLight } from './positionalLights.js';

/** What an area light reads beside its row: the area light atlas and Godot's LTC tables. */
export interface AreaLightTextures {
  readonly atlas: THREE.Texture;
  readonly lut1: THREE.Texture;
  readonly lut2: THREE.Texture;
}

/**
 * True when a light of `lights` is an area light.
 * @perFrame
 */
export function hasAreaLight(lights: readonly PositionalLight[]): boolean {
  for (let index = 0; index < lights.length; index++) if (lights[index]!.area) return true;
  return false;
}

/**
 * Binds the textures of a render's area lights, or placeholders for a render with none, which reads none.
 * @perFrame
 */
export function bindAreaLightTextures(
  textures: ReadonlyMap<string, TextureNode>,
  areaLights: AreaLightTextures | undefined
): void {
  bindTexture(textures, 'area_light_atlas', areaLights?.atlas);
  bindTexture(textures, 'ltc_lut1', areaLights?.lut1);
  bindTexture(textures, 'ltc_lut2', areaLights?.lut2);
}

function bindTexture(
  textures: ReadonlyMap<string, TextureNode>,
  name: string,
  texture?: THREE.Texture
): void {
  const node = textures.get(name);
  if (node) node.value = texture ?? placeholderOf('texture2D');
}

/**
 * Sets `cluster_has_area_light` beside the MultiMesh bits (4.7.2 `render_forward_clustered.cpp:2185`).
 * @perFrame
 */
export function specialiseAreaLights(
  specialisations: ReadonlyMap<string, Specialisation>,
  drawsAreaLights: boolean
): void {
  const packed = specialisations.get(PACKED_1);
  if (!packed) return;
  const bits = packed.value as number;
  const bit = PackedSpecialisation1Bit.CLUSTER_HAS_AREA_LIGHT;
  packed.value = (drawsAreaLights ? bits | bit : bits & ~bit) >>> 0;
}
