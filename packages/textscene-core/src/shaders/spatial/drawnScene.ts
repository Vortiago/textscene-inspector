import { casterScreenNow, casterViewportNow, shadowCastOf } from '../pipeline/shadowCasters.js';
import type { SpatialDraw, SpatialScene } from './spatialBindings.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** A scene whose per-draw fields `sceneOfDraw` writes. */
export type DrawnScene = { -readonly [Field in keyof SpatialScene]: SpatialScene[Field] };

/**
 * Writes into `scene`, the caller's, what the draw `drawn` of `spatial` reads, and answers it.
 * @perFrame
 */
export function sceneOfDraw(spatial: TranspiledSpatial, scene: DrawnScene, drawn: SpatialDraw): SpatialScene {
  scene.camera = drawn.camera as SpatialScene['camera'];
  scene.drawsColour = drawn.material === spatial.material || drawn.material === spatial.addedPassMaterial;
  scene.shadowCast = shadowCastOf(drawn.material);
  scene.shadowViewport = casterViewportNow() ?? undefined;
  scene.shadowScreen = casterScreenNow() ?? undefined;
  scene.mainCamera = drawn.mainCamera;
  return scene;
}
