import * as THREE from 'three';
import { nodeObject } from 'three/tsl';
import { TextureNode, type NodeBuilder } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { readAsStored } from './readAsStored.js';
import { perObject } from '@textscene/utils/perObject';
import { ShaderUvTextureNode } from '../uniforms/shaderUvTexture.js';

/** WebGL reads a depth compared or raw, never both (ES 3.0 §3.8.13). */
const twinOf = perObject((node: TextureNode): TextureNode => {
  const twin = nodeObject(new ComparedTextureNode(unboundDepthOf(node))) as unknown as TextureNode;
  readAsStored(twin);
  return twin;
});

const unboundDepthOf = perObject((_node: TextureNode) => unboundDepth());

// One per read: three merges uniforms of one texture (r187 `TextureNode.js:251`), changing the program.
function unboundDepth(): THREE.DepthTexture {
  const depth = new THREE.DepthTexture(1, 1);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.needsUpdate = true;
  return depth;
}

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

  // Level 0 as Godot reads it: ANGLE writes `textureLod` as SampleCmp, whose derivatives break in loops.
  generateSnippet(
    builder: NodeBuilder,
    textureProperty: string,
    uvSnippet: string,
    ...rest: Snippet[]
  ): string {
    const [level, bias, depth, compare, grad, gather, offset] = rest;
    if (compare && ![level, bias, depth, grad, gather, offset].some(Boolean)) {
      return `textureGrad( ${textureProperty}, vec3( ${uvSnippet}, ${compare} ), vec2( 0.0 ), vec2( 0.0 ) )`;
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

/**
 * Gives `node`'s compared reads `depth`, or their own one-texel depth while there is none.
 * @perFrame
 */
export function bindComparedDepth(
  node: TextureNode,
  depth: THREE.DepthTexture | undefined,
  bind: BindTexture = bindTexture
): void {
  bind(twinOf(node), depth ?? unboundDepthOf(node));
}
