/** The strip order: slot 0 to 3 walks the base ring, 4 to 7 the one at the tip (`ray_cast_3d.cpp:414`). */
export const RAY_CAST_3D_PYRAMID_STRIP = [4, 5, 0, 1, 2, 5, 6, 4, 7, 0, 3, 2, 7, 6] as const;

/** The strip vertices Godot pushes (`ray_cast_3d.cpp:414`). */
export const RAY_CAST_3D_STRIP_VERTICES = 14;

/** `_debug_shape_thickness = 2` (`ray_cast_3d.h:57`). */
export const RAY_CAST_3D_DEFAULT_DEBUG_SHAPE_THICKNESS = 2;

/** `enabled = true` of RayCast3D and ShapeCast3D (`ray_cast_3d.h:40`, `shape_cast_3d.h:41`). */
export const CAST_3D_DEFAULT_ENABLED = true;
