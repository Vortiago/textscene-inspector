import type * as THREE from 'three';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { positionalShadowNormalBias } from '../../../godot/rendering/lights/positionalShadow.js';
import type { AtlasLight } from './adoptAtlasShadow.js';
import type { PositionalShadowDeclaration } from './declaration.js';
import { AtlasOmniShadow } from './atlasOmniShadow.js';

/**
 * A null slot draws no shadow (`slotOpacity.ts`) and leaves the light's map alone.
 * @perFrame
 */
export function fitPositionalShadow(
  light: AtlasLight,
  slot: PositionalShadowSlot | null,
  declaration: PositionalShadowDeclaration
): void {
  const { shadow } = light;
  if (shadow instanceof AtlasOmniShadow)
    shadow.setShadowMode(light as THREE.PointLight, declaration.isDualParaboloid === true);
  shadow.place(slot);
  if (slot === null) return;
  shadow.normalBias = positionalShadowNormalBias(declaration.normalBias, slot.size);
  // Each lookup spreads it in its own units (`positionalShadowLookup.ts`).
  shadow.radius = declaration.softShadowRadius;
  // three builds the projection only for its own map or a moved far plane (r187 `WebGLShadowMap.js:277`).
  shadow.camera.updateProjectionMatrix();
}
