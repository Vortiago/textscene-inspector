import * as THREE from 'three';
import { nodeObject } from 'three/tsl';
import { TextureNode } from 'three/webgpu';
import { readAsStored } from './readAsStored.js';
import { perObject } from '@textscene/utils/perObject';

/** WebGL reads a depth compared or raw, never both (ES 3.0 §3.8.13). */
const twinOf = perObject((_node: TextureNode): TextureNode => {
  const twin = nodeObject(new ComparedTextureNode(UNBOUND_DEPTH)) as unknown as TextureNode;
  readAsStored(twin);
  return twin;
});

/** A compared read samples this while no depth is bound, as a `sampler2DShadow` needs one. */
export const UNBOUND_DEPTH: THREE.DepthTexture = (() => {
  const depth = new THREE.DepthTexture(1, 1);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.needsUpdate = true;
  return depth;
})();

/** A swap of the bound depth keeps the program: three's key hashes the filters too (`TextureNode.js:274`). */
class ComparedTextureNode extends TextureNode {
  // Off, as Godot has no UV matrix: three turns it on for a node with no UV (r187 `TextureNode.js:190`).
  override updateMatrix = false;

  override customCacheKey(): number {
    return this.id;
  }
}

/** The node every compared read of `node`'s texture samples, made on the first call. */
export function comparedTextureOf(node: TextureNode): TextureNode {
  return twinOf(node);
}
