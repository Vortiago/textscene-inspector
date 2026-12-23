import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers.js';

/** The layers of the drawn instance. The draw hooks write it, and Godot's default holds between draws. */
export const instanceLayers = Uint32Array.of(GODOT_DEFAULT_VISUAL_LAYERS);
