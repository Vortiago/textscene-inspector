/** `MAX((a - 0.2) * 0.02, 0)` of an alpha of 1 (`cpu_particles_3d_gizmo_plugin.cpp:41`). */
export const CPU_PARTICLES_3D_GIZMO_SOLID_BOX_ALPHA = 0.016;

/** The alpha of `lightmap_lines_material` (`lightmap_gi_gizmo_plugin.cpp:41-45`). */
export const LIGHTMAP_GI_GIZMO_LINE_ALPHA = 0.1;

/** The sphere's grid (`lightmap_gi_gizmo_plugin.cpp:128-129`). */
export const LIGHTMAP_GI_GIZMO_SPHERE_STACKS = 8;

/** The alpha of `reflection_internal_material` (`reflection_probe_gizmo_plugin.cpp:46`). */
export const REFLECTION_PROBE_GIZMO_INTERNAL_LINES_ALPHA = 0.5;

/** Half the length of each segment of the origin cross (`reflection_probe_gizmo_plugin.cpp:193-197`). */
export const REFLECTION_PROBE_GIZMO_ORIGIN_CROSS_HALF_LENGTH = 0.25;

/** The alpha of the solid material (`visible_on_screen_notifier_3d_gizmo_plugin.cpp:40`). */
export const VISIBLE_ON_SCREEN_NOTIFIER_3D_GIZMO_SOLID_ALPHA = 0.1;

/** The alpha of `voxel_gi_internal_material` (`voxel_gi_gizmo_plugin.cpp:47-48`). */
export const VOXEL_GI_GIZMO_GRID_ALPHA = 0.02;

/** The scissor of the icon material (`node_3d_editor_gizmos.cpp:974-975`). */
export const NODE_3D_EDITOR_ICON_ALPHA_SCISSOR = 0.1;

// node_3d_editor_gizmos.cpp:299
export const GIZMO_VERTEX_ALPHA = { selected: 0.8, unselected: 0.2 } as const;

// skeleton_3d_editor_plugin.cpp:1883-1884
export const SKELETON_3D_GIZMO_RING = { along: 0.2, radius: 0.1 } as const;

// spring_bone_3d_gizmo_plugin.cpp:329,353
export const SPRING_BONE_GIZMO_CIRCLE_STEPS = 16;

// spring_bone_3d_gizmo_plugin.cpp:401-408
export const SPRING_BONE_PLANE_GIZMO = {
  arrow: { tip: 0.5, headBase: 0.3, headHalfWidth: 0.1, shaftHalfWidth: 0.05 },
  rect: { size: 1, steps: 9 },
} as const;
