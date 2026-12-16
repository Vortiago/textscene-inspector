import * as THREE from 'three';
import { decalAtlasRect } from '../../nodes/3d/decal/decalAtlas.js';
import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';

const declaration = userDataDeclaration<THREE.Texture>(
  'godotLightProjector',
  (candidate) => (candidate as Partial<THREE.Texture>).isTexture === true
);

/** @perFrame */
export function lightProjectorPlacement(light: THREE.Light) {
  const texture = declaration.read(light);
  return texture && decalAtlasRect(texture);
}

/** The `userData` through which a light carries the projector texture the decal atlas holds for it. */
export function lightProjectorUserData(texture: THREE.Texture | null): Record<string, unknown> {
  return texture ? declaration.userData(texture) : {};
}

/**
 * Where `light`'s projector lies in the decal atlas, or nothing for none or one the atlas does not hold.
 * @perFrame
 */
export function lightProjectorRect(light: THREE.Light): THREE.Vector4 | undefined {
  const rect = lightProjectorPlacement(light);
  return rect ? new THREE.Vector4(rect.x, rect.y, rect.width, rect.height) : undefined;
}
