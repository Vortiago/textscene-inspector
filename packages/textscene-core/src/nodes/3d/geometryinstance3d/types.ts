/** The GeometryInstance3D properties every drawn leaf reads. */

import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../../godot/scene/visualLayers';
import { NO_VISIBILITY_RANGE, type VisibilityRange } from '../../../godot/rendering/visibilityRange';
import type { Aabb } from '../../../godot/math/aabb';
import { DEFAULT_SORTING } from '../../../godot/scene/geometryInstance';
import type { InstanceSorting } from '../../../godot/rendering/sortDepth';
import type { VisualInstance3DProperties } from '../visualinstance3d/types';

export interface GeometryInstance3DProperties extends VisualInstance3DProperties {
  /** `transparency`: 0 is opaque, and 1 is fully transparent. */
  transparency: number;
  /** `cast_shadow`, a `ShadowCastingSetting`. */
  castShadow: number;
  /** The `visibility_range_*` group: the camera distances the instance draws at. */
  visibilityRange: VisibilityRange;
  /** `custom_aabb`, which replaces a mesh's own box. Null for none, which an all-zero box also means. */
  customAabb: Aabb | null;
  /** `extra_cull_margin` grows the local box, including a custom one, before the node transform. */
  extraCullMargin: number;
  /** `lod_bias`: scales each mesh LOD's error, so a larger bias keeps detail farther away. */
  lodBias: number;
  /** `ignore_occlusion_culling`: occluders never hide the instance. */
  ignoresOcclusionCulling: boolean;
  /** The raw `material_override` reference, which draws every surface in place of its own material. */
  materialOverride: string | undefined;
  /** The raw `material_overlay` reference, which draws every surface a second time. */
  materialOverlay: string | undefined;
  /** `instance_shader_parameters/<name>`: the text of the node's value of each `instance` uniform. */
  instanceShaderParameters: Readonly<Record<string, string>>;
  /** `gi_mode` is `GI_MODE_DYNAMIC`: a LightmapGI's capture probes light the instance. */
  usesDynamicGi: boolean;
  /** `sorting_offset` and `sorting_use_aabb_center`: the depth the alpha pass sorts the instance by. */
  sorting: InstanceSorting;
}

/** Godot's defaults (`visual_instance_3d.h:122-140`), which a scene that sets no value keeps. */
export const GEOMETRY_INSTANCE_DEFAULTS: Readonly<
  Pick<
    GeometryInstance3DProperties,
    | 'layers'
    | 'transparency'
    | 'castShadow'
    | 'visibilityRange'
    | 'customAabb'
    | 'extraCullMargin'
    | 'lodBias'
    | 'ignoresOcclusionCulling'
    | 'materialOverride'
    | 'materialOverlay'
    | 'instanceShaderParameters'
    | 'usesDynamicGi'
    | 'sorting'
  >
> = Object.freeze({
  layers: GODOT_DEFAULT_VISUAL_LAYERS,
  transparency: 0,
  castShadow: ShadowCastingSetting.ON,
  visibilityRange: NO_VISIBILITY_RANGE,
  customAabb: null,
  extraCullMargin: 0,
  lodBias: 1,
  ignoresOcclusionCulling: false,
  materialOverride: undefined,
  materialOverlay: undefined,
  instanceShaderParameters: {},
  usesDynamicGi: false,
  sorting: DEFAULT_SORTING,
});
