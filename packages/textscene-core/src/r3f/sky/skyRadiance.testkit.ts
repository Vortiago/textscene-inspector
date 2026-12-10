/** The shown sky's layer slot, as every reader receives it through `skyRadianceUniforms`. */

import type * as THREE from 'three';
import { skyRadianceUniforms } from './skyRadiance';

/** The name of the layer array uniform, which `skyRadianceUniforms` hands every reader. */
export const SKY_LAYERS_UNIFORM = 'godotSkyLayers';

export const skyLayersSlot = skyRadianceUniforms()[SKY_LAYERS_UNIFORM]!.value as THREE.DataArrayTexture;

/** Where `SkyRadiance.show` writes whether surfaces reflect the sky: the `y` of the second `vec4`. */
export const REFLECTION_SLOT = 5;

/** The shown sky's values, as every reader receives them through `skyRadianceUniforms`. */
export const shownValues = skyRadianceUniforms()['godotShownSky']!.value as Float32Array;
