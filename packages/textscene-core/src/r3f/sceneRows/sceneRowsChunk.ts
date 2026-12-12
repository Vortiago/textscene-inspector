/**
 * The rows of a scene's reflection probes and decals, which one float texture holds: a fragment shader
 * has 16 texture units, and a material with many maps needs them all. The probes' rows come first, in
 * the rows the atlas has layers for, and the decals' follow.
 */

import { REFLECTION_ATLAS_COUNT } from '../../godot/rendering/environment/reflectionProbe.js';

/** The row of the first decal: the rows before it are the probes', and a scene holds at most this many. */
export const DECAL_FIRST_ROW = REFLECTION_ATLAS_COUNT;
