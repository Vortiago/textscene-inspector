/** Godot 4.6.3's GeometryInstance3D facts a scene's properties carry. */

import { enumNamesByValue } from '../classdb/enumNames.js';
import type { InstanceSorting } from '../rendering/sortDepth.js';

/** `GeometryInstance3D::GIMode` (`scene/3d/visual_instance_3d.h:101-105`). */
export const GiMode = {
  DISABLED: 0,
  STATIC: 1,
  DYNAMIC: 2,
} as const;

/** Each GI mode by its integer, spelled as its constant without `GI_MODE_`. */
export const GEOMETRY_INSTANCE_3D_GI_MODE_NAMES = enumNamesByValue(GiMode);

/** Each `LightmapScale`'s texel scale (`visual_instance_3d.cpp:438-456`). */
export const LIGHTMAP_SCALE_TEXEL_SCALES = [1, 2, 4, 8] as const;

/** `visual_instance_3d.h:43-44`. */
export const DEFAULT_SORTING: InstanceSorting = Object.freeze({ offset: 0, usesAabbCenter: true });
