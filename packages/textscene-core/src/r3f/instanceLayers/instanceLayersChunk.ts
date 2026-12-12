/**
 * The layers of the instance being drawn, in every program that tests a mask against them: the
 * reflection probes' (`probeShaderChunk.ts`) and the decals' (`decalShaderChunk.ts`). The draw hooks
 * write the value (`instanceLayers.ts`), and Godot's default holds between draws.
 */

import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers.js';

export const instanceLayers = Uint32Array.of(GODOT_DEFAULT_VISUAL_LAYERS);
