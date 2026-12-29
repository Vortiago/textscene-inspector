import type { Vector2 } from '../math/vector.js';

// ray_cast_2d.h:40, shape_cast_2d.h:42
export const CAST_2D_DEFAULT_ENABLED = true;

// ray_cast_2d.h:51, shape_cast_2d.h:46
export const CAST_2D_DEFAULT_TARGET_POSITION: Vector2 = Object.freeze({ x: 0, y: 50 });

// shape_cast_2d.cpp:238
export const SHAPE_CAST_2D_LEAST_STEPS = 2;
export const SHAPE_CAST_2D_STEPS_PER_DIAGONAL = 4;
