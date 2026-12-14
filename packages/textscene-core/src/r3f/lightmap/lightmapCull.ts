import type * as THREE from 'three';
import { transformBox } from '../../shaders/pipeline/transformBox';
import { hasSurface } from '../../godot/math/aabb';
import { copyAabb } from '../visibilityRange/placements';
import { visibleInTree } from '../visibleInTree';
import type { LightmapInstance } from './sceneLightmaps';

/** The cull indexes a visible LightmapGI whose bounds have a surface (renderer_scene_cull.cpp:1679-1681). */
export function isIndexedLightmap({ bounds, object }: LightmapInstance): boolean {
  return hasSurface(bounds.size) && visibleInTree(object);
}

/** Writes the LightmapGI's bounds in world space into `target`. */
export function worldBoundsOf({ bounds, object }: LightmapInstance, target: THREE.Box3): THREE.Box3 {
  copyAabb(target, bounds);
  return transformBox(target, object.matrixWorld);
}
