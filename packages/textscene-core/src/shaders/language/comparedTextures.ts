import * as THREE from 'three';
import { nodeObject } from 'three/tsl';
import { TextureNode, type NodeBuilder } from 'three/webgpu';
import { readAsStored } from './readAsStored.js';
import { perObject } from '@textscene/utils/perObject';
import { ShaderUvTextureNode } from '../uniforms/shaderUvTexture.js';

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

type Snippet = string | null | undefined;

/** Three's untyped `TextureNode.generateSnippet` (r187 `TextureNode.js:603`). */
interface SnippetGenerator {
  generateSnippet(this: TextureNode, builder: NodeBuilder, ...snippets: Snippet[]): string;
}

/** A swap of the bound depth keeps the program: three's key hashes the filters too (`TextureNode.js:274`). */
class ComparedTextureNode extends ShaderUvTextureNode {
  override customCacheKey(): number {
    return this.id;
  }

  // Level 0, as the atlas has one: D3D unrolls a loop of implicit-level compares, and ANGLE's compile stalls.
  generateSnippet(
    builder: NodeBuilder,
    textureProperty: string,
    uvSnippet: string,
    ...rest: Snippet[]
  ): string {
    const [level, bias, depth, compare, grad, gather, offset] = rest;
    if (compare && ![level, bias, depth, grad, gather, offset].some(Boolean)) {
      return `textureLod( ${textureProperty}, vec3( ${uvSnippet}, ${compare} ), 0.0 )`;
    }
    const generate = (TextureNode.prototype as unknown as SnippetGenerator).generateSnippet;
    return generate.call(this, builder, textureProperty, uvSnippet, ...rest);
  }
}

/**
 * The node every compared read of `node`'s texture samples, made on the first call.
 * @perFrame
 */
export function comparedTextureOf(node: TextureNode): TextureNode {
  return twinOf(node);
}
