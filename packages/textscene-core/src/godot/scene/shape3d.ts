import { MATERIAL_RENDER_PRIORITY_MIN } from '../rendering/rendering.js';

// shape_3d.cpp:127
export const SHAPE_3D_DEBUG_FILL_ALPHA = 0.0625;

// scene_tree.cpp:1029
export const SHAPE_3D_DEBUG_RENDER_PRIORITY = MATERIAL_RENDER_PRIORITY_MIN + 1;

// sphere_shape_3d.cpp:58-74
export const SPHERE_SHAPE_3D_DEBUG_GRID = { radialSegments: 32, rings: 32 } as const;

// capsule_shape_3d.cpp:71-87
export const CAPSULE_SHAPE_3D_DEBUG_GRID = { radialSegments: 32, rings: 8 } as const;

// cylinder_shape_3d.cpp:64-80
export const CYLINDER_SHAPE_3D_DEBUG_GRID = { radialSegments: 32, rings: 4 } as const;
