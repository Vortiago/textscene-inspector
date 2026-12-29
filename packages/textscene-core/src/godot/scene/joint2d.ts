import type { Rgba } from '../math/math.js';

/** Half the bar every 2D joint draws across its axis. */
// pin_joint_2d.cpp:46
export const JOINT_2D_BAR_HALF_LENGTH = 10;

// pin_joint_2d.cpp:45, groove_joint_2d.cpp:46, damped_spring_joint_2d.cpp:46
export const JOINT_2D_COLOR: Rgba = Object.freeze({ r: 0.7, g: 0.6, b: 0, a: 0.5 });
export const JOINT_2D_LINE_WIDTH = 3;

// groove_joint_2d.cpp:49
export const GROOVE_JOINT_2D_OFFSET_COLOR: Rgba = Object.freeze({ r: 0.8, g: 0.8, b: 0.9, a: 0.5 });
export const GROOVE_JOINT_2D_OFFSET_LINE_WIDTH = 5;
