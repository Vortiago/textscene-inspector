/** Pixels of pointer travel up to which a press and release is a click (`node_3d_editor_plugin.cpp:2342`). */
export const NODE_3D_EDITOR_CLICK_TRAVEL_PX = 8;

/** The physical key of each `spatial_editor/freelook_*` direction (`node_3d_editor_plugin.cpp:6100-6105`). */
export const NODE_3D_EDITOR_FREELOOK_KEYS = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  KeyQ: 'down',
  KeyE: 'up',
} as const;
