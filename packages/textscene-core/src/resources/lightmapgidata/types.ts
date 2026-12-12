/** A LightmapGIData resource as the renderer reads it (`scene/3d/lightmap_gi.h:45-129`). */

import type { Aabb } from '../../godot/math/aabb';
import type { Rect2Value } from '../../parser/valueParsers';
import type { CaptureProbes } from './captureProbes';

/** One baked instance (`LightmapGIData::User`, `lightmap_gi.h:53-58`). */
export interface LightmapUser {
  /** The node's path, relative to the LightmapGI that holds the data. */
  path: string;
  /** Where the instance's UV2 lands in its slice: `uv2 * size + position`. */
  uvScale: Rect2Value;
  /** The atlas layer the instance samples, before the spherical-harmonics stride. */
  sliceIndex: number;
  /** The mesh of a GridMap or a MultiMesh the user means, or -1 for the node's own mesh. */
  subInstance: number;
}

export interface LightmapGIData {
  /** The `res://` path of each TextureLayered whose layers make the atlas, in order. */
  lightmapTextures: readonly string[];
  /** The `res://` path of each TextureLayered whose layers make the shadowmask atlas, in order. */
  shadowmaskTextures: readonly string[];
  /** Whether each slice holds four layers of directional light (`lightmap_gi.cpp:1843-1868`). */
  usesSphericalHarmonics: boolean;
  /** The users a LightmapGI assigns the data to. */
  users: readonly LightmapUser[];
  /** The capture's bounds in the LightmapGI's space, which the renderer culls the lightmap by. */
  bounds: Aabb;
  /** The exposure factor the bake ran at, which the lightmap divides out of the scene's (`lightmap_gi.h:70`). */
  bakedExposure: number;
  /** The probes a dynamic instance takes its ambient light from, null when the data keeps none. */
  captureProbes: CaptureProbes | null;
  /** Whether the capture replaces every exterior one it overlaps (`renderer_scene_cull.cpp:2099-2105`). */
  interior: boolean;
}
