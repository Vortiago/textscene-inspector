import type { Texture } from 'three';
import { Node as TslNode, NodeUpdateType, type Node, type NodeFrame, type TextureNode } from 'three/webgpu';

/** Three asks for the program key before a lazy shader function constructs the read. */
export interface ReadSampler extends TextureNode {
  textureBuildKey?: (texture: Texture) => string | boolean;
}

/**
 * A read whose program depends on the bound texture: three's program key misses it, so dispose rebuilds.
 * @canonical Rebuild the program when the bound texture needs another one.
 */
export abstract class TextureBuiltNode<Key extends string | boolean> extends TslNode {
  // eslint-disable-next-line no-restricted-syntax -- each draw may bind a texture that needs another program
  override updateType = NodeUpdateType.RENDER;
  /** Written only by `setup`: the key three built the program from. */
  private builtKey: Key | undefined;

  constructor(
    type: string,
    protected readonly textureNode: TextureNode,
    private readonly keyOf: (texture: Texture) => Key
  ) {
    super(type);
  }

  /** The composite for `key`. three sets it up once for every stage that reaches it. */
  protected abstract composite(key: Key): Node;

  override setup(): Node {
    this.builtKey = this.keyOf(this.textureNode.value);
    return this.composite(this.builtKey);
  }

  override update(frame: NodeFrame): undefined {
    if (this.builtKey !== undefined && this.builtKey !== this.keyOf(this.textureNode.value))
      frame.material!.dispose();
    return undefined;
  }
}
