/**
 * The walk over a glTF asset's surface materials that every per-surface rule shares: the
 * importer's sidecar corrections, the per-consumer clone and its disposal.
 */

import * as THREE from 'three';

/**
 * A material slot visitor: the material, the setter that replaces it in place, and a reader
 * for what the slot holds later, after other writers may have replaced it.
 */
type SurfaceVisitor = (
  material: THREE.Material,
  assign: (replacement: THREE.Material) => void,
  read: () => THREE.Material | undefined
) => void;

/**
 * One node's material slot or slots. Gated on the slot, not on `isMesh`, because a glTF's
 * non-triangle primitives arrive as `Points`/`Line` with a material the importer's
 * per-surface rules reach too.
 */
function slotsOfNode(node: THREE.Object3D): SurfaceSlot[] {
  // The classes that draw a material: a mesh and its skinned and instanced selves, a glTF's points and lines, a sprite.
  const drawn = node as THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite;
  const slot = drawn.material as THREE.Material | THREE.Material[] | undefined;
  if (!slot) return [];
  if (Array.isArray(slot)) {
    return slot.map((_, index) => ({
      assign: (replacement: THREE.Material) => {
        slot[index] = replacement;
      },
      read: () => slot[index],
    }));
  }
  return [
    {
      assign: (replacement: THREE.Material) => {
        drawn.material = replacement;
      },
      read: () => drawn.material as THREE.Material | undefined,
    },
  ];
}

/**
 * Visit every surface material under `object`, with the setter for its own slot.
 *
 * @canonical The surface material slots under an object
 */
export function forEachSurfaceMaterial(object: THREE.Object3D, visit: SurfaceVisitor): void {
  object.traverse((node) => {
    for (const slot of slotsOfNode(node)) {
      const material = slot.read();
      if (material !== undefined) visit(material, slot.assign, slot.read);
    }
  });
}

/** One material slot: swaps its material in place, and reads what it holds after other writers. */
interface SurfaceSlot {
  assign(replacement: THREE.Material): void;
  read(): THREE.Material | undefined;
}

/** @canonical The texture slots on an imported glTF surface material */
export function forEachMaterialTexture(
  material: THREE.Material,
  visit: (texture: THREE.Texture, key: string) => void
): void {
  for (const [key, value] of Object.entries(material)) {
    if ((value as THREE.Texture | null)?.isTexture === true) visit(value, key);
  }
}
