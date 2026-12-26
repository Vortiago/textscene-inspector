import type { Texture } from 'three';
import {
  Node as TslNode,
  NodeUpdateType,
  type Node,
  type NodeBuilder,
  type NodeFrame,
  type TextureNode,
} from 'three/webgpu';
import { isLuminanceVolume } from '../uniforms/srgbView.js';
import { CONSTRUCTORS, scalarNode } from './emitConstant.js';
import { shapeOf, vectorType } from './types.js';

/** Three asks for the program key before a lazy shader function constructs the read. */
export interface ReadSampler extends TextureNode {
  textureBuildKey?: (texture: Texture) => string | boolean;
  /** The last key the binding reported to all its materials, including other passes and copies. */
  boundBuild?: { key: string | boolean; readers: ReadonlySet<() => void> };
}

/** Three narrows the GL texel to the stored channels. A scalar cast would fill all four with red. */
class TexelRead extends TslNode {
  constructor(
    private readonly read: Node,
    private readonly texture: TextureNode
  ) {
    super();
  }

  override getNodeType(builder: NodeBuilder): string {
    return vectorType(shapeOf(this.read.getNodeType(builder))!.scalar, 4);
  }

  override setup(builder: NodeBuilder): Node {
    const { scalar, lanes } = shapeOf(this.read.getNodeType(builder))!;
    if (lanes === 4) return this.read;
    const make = CONSTRUCTORS[vectorType(scalar, 4)]!;
    const alpha = scalarNode(scalar, 1);
    // texture_storage.cpp:1846-1852
    if (isLuminanceVolume(this.texture.value)) return make(this.read, this.read, this.read, alpha);
    const zero = scalarNode(scalar, 0);
    if (lanes === 1) return make(this.read, zero, zero, alpha);
    return lanes === 2 ? make(this.read, zero, alpha) : make(this.read, alpha);
  }
}

/** @canonical Restore a sampled texel's missing channels at build time, before any swizzle or bit cast. */
export function texelChannels(read: Node, texture: TextureNode): Node {
  return new TexelRead(read, texture) as unknown as Node;
}

const notifyReader = (reader: () => void) => reader();

/**
 * An in-place change to a filter or mip chain can bypass the sampler binding's set call.
 * @canonical Rebuild the program when the bound texture needs another one.
 */
export abstract class TextureBuiltNode<Key extends string | boolean> extends TslNode {
  // eslint-disable-next-line no-restricted-syntax -- each draw may bind a texture that needs another program
  override updateType = NodeUpdateType.RENDER;
  /** Written only by `setup`: the key three built the program from. */
  private builtKey: Key | undefined;
  private readonly binding: ReadSampler['boundBuild'];

  constructor(
    type: string,
    protected readonly textureNode: TextureNode,
    private readonly keyOf: (texture: Texture) => Key
  ) {
    super(type);
    this.binding = (textureNode.getBase() as ReadSampler).boundBuild;
  }

  /** The composite for `key`. three sets it up once for every stage that reaches it. */
  protected abstract composite(key: Key): Node;

  override setup(): Node {
    this.builtKey = this.keyOf(this.textureNode.value);
    return this.composite(this.builtKey);
  }

  override update(frame: NodeFrame): undefined {
    if (this.builtKey === undefined) return;
    const key = this.keyOf(this.textureNode.value);
    const bound = this.binding;
    // Three updates the old program before looking up the one `set` requested (WebGLRenderer.js:2176).
    if (bound?.readers.size) {
      if (bound.key !== key) {
        bound.key = key;
        bound.readers.forEach(notifyReader);
      }
    } else if (this.builtKey !== key) frame.material!.dispose();
    return undefined;
  }
}
