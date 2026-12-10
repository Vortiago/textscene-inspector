/**
 * The layers of the instance being drawn, in every program that tests a mask against them: the
 * reflection probes' (`probeShaderChunk.ts`) and the decals' (`decalShaderChunk.ts`). The draw hooks
 * write the value (`instanceLayers.ts`), and Godot's default holds between draws.
 */

import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers.js';
import { installedOr } from '../../shaders/uniforms/litUniform.js';

const INSTANCE_LAYERS_UNIFORM = 'godotInstanceLayers';

// After a dev server reloads this module, the value is the one the earlier evaluation installed.
export const instanceLayers = installedOr(INSTANCE_LAYERS_UNIFORM, Uint32Array, () =>
  Uint32Array.of(GODOT_DEFAULT_VISUAL_LAYERS)
);
