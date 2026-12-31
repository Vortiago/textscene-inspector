import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { PackedSpecialisation1Bit } from '../../godot/rendering/sceneSpecialisation.js';
import type { Specialisation } from '../template/specialisation.js';
import { PACKED_1 } from './multiMesh.js';

/** What an area light reads beside its row: the area light atlas and Godot's LTC tables. */
export interface AreaLightTextures {
  readonly atlas: THREE.Texture;
  readonly lut1: THREE.Texture;
  readonly lut2: THREE.Texture;
}

/**
 * Binds the textures of a render's area lights, or placeholders for a render with none, which reads none.
 * @perFrame
 */
export function bindAreaLightTextures(
  textures: ReadonlyMap<string, TextureNode>,
  areaLights: AreaLightTextures | undefined,
  bind: BindTexture = bindTexture
): void {
  bindAreaTexture(textures, bind, 'area_light_atlas', areaLights?.atlas);
  bindAreaTexture(textures, bind, 'ltc_lut1', areaLights?.lut1);
  bindAreaTexture(textures, bind, 'ltc_lut2', areaLights?.lut2);
}

function bindAreaTexture(
  textures: ReadonlyMap<string, TextureNode>,
  bind: BindTexture,
  name: string,
  texture?: THREE.Texture
): void {
  const node = textures.get(name);
  if (node) bind(node, texture ?? placeholderOf('texture2D'));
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
