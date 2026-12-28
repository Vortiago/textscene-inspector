import type * as THREE from 'three';
import type { ScenePass } from '../pipeline/scenePass.js';
import type { BoundNodeMaterial } from '../uniforms/boundMaterial.js';
import { casterScreenNow, casterViewportNow, shadowCastOf } from '../pipeline/shadowCasters.js';
import type { SpatialDraw, SpatialScene } from './spatialBindings.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** A scene whose per-draw fields `sceneOfDraw` writes. */
export type DrawnScene = { -readonly [Field in keyof SpatialScene]: SpatialScene[Field] };

/**
 * The separate-specular variant writes to another target but reads the same lights as colour.
 * @perFrame
 */
export function spatialPassKind(spatial: TranspiledSpatial, material: THREE.Material): ScenePass['kind'] {
  if (material === spatial.material || material === spatial.addedPassMaterial)
    return spatial.material.transparent ? 'alpha' : 'opaque';
  if (shadowCastOf(material)) return 'shadow';
  return (material as BoundNodeMaterial).codeKey?.pass === 'separate-specular' ? 'specular' : 'depth';
}

/**
 * Writes into `scene`, the caller's, what the draw `drawn` of `spatial` reads, and answers it.
 * @perFrame
 */
export function sceneOfDraw(spatial: TranspiledSpatial, scene: DrawnScene, drawn: SpatialDraw): SpatialScene {
  scene.camera = drawn.camera as SpatialScene['camera'];
  const kind = spatialPassKind(spatial, drawn.material);
  scene.drawsColour = kind !== 'depth' && kind !== 'shadow';
  scene.shadowCast = shadowCastOf(drawn.material);
  scene.shadowViewport = casterViewportNow() ?? undefined;
  scene.shadowScreen = casterScreenNow() ?? undefined;
  scene.mainCamera = drawn.mainCamera;
  return scene;
}
