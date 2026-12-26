/**
 * Gives a declared omni or spot light the shadow that draws into the positional shadow atlas, in
 * place of the one three built with the light. An area light's component gives it its own.
 */

import * as THREE from 'three';
import { AtlasOmniShadow } from './atlasOmniShadow.js';
import { AtlasSpotShadow } from './atlasSpotShadow.js';
import { isAreaShadowLight, type AreaShadowLight } from './atlasAreaShadow.js';
import type { PositionalLight } from './viewportShadowAtlas.js';

/** An omni, spot or area light whose shadow draws into the atlas. */
export type AtlasLight =
  | (THREE.PointLight & { shadow: AtlasOmniShadow })
  | (THREE.SpotLight & { shadow: AtlasSpotShadow })
  | AreaShadowLight;

/** @canonical Identify a light that uses the positional shadow atlas */
/** @perFrame */
export function isAtlasLight(light: THREE.Light): light is AtlasLight {
  const { shadow } = light as { shadow?: unknown };
  return shadow instanceof AtlasSpotShadow || shadow instanceof AtlasOmniShadow || isAreaShadowLight(light);
}

/**
 * The light, its shadow replaced once. The new shadow copies what the light's component set on the
 * old one (`LightShadow.copy`), and react-three-fiber sets each later change on the light's current
 * shadow. The old shadow frees the map three built for it.
 * @perFrame
 */
export function adoptAtlasShadow(light: PositionalLight): AtlasLight {
  if (isAreaShadowLight(light)) return light;
  if (light instanceof THREE.SpotLight) {
    if (!(light.shadow instanceof AtlasSpotShadow))
      light.shadow = replaced(light.shadow, new AtlasSpotShadow());
    return light as AtlasLight;
  }
  if (!(light.shadow instanceof AtlasOmniShadow))
    light.shadow = replaced(light.shadow, new AtlasOmniShadow());
  return light as AtlasLight;
}

function replaced<T extends THREE.LightShadow>(old: THREE.LightShadow, next: T): T {
  const map = next.map;
  next.copy(old);
  next.map = map;
  old.dispose();
  return next;
}
