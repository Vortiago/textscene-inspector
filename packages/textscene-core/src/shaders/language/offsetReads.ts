import * as TSL from 'three/tsl';
import { Node as TslNode, type Node, type NodeBuilder, type TextureNode } from 'three/webgpu';
import { rowsFlipOf } from './readAsStored.js';

/** An offset with its row negated where `isNegated`, as text: GLSL takes only a constant offset. */
class RowsOffsetNode extends TslNode {
  constructor(
    private readonly offset: Node,
    private readonly isNegated: boolean
  ) {
    super('ivec2');
  }

  // Text, not TSL: TSL holds a node it reads twice in a variable, which no offset may be.
  override generate(builder: NodeBuilder): string {
    const offset = this.offset.build(builder, 'ivec2') as string;
    return this.isNegated ? `ivec2( ( ${offset} ).x, -( ${offset} ).y )` : offset;
  }
}

/** Three's own flip of `texture`, which its setup makes after this read's (r187 `TextureNode.js:416`). */
class ThreeFlipNode extends TslNode {
  constructor(private readonly texture: TextureNode) {
    super('bool');
  }

  override generate(builder: NodeBuilder): string {
    return (rowsFlipOf(this.texture)?.build(builder, 'bool') as string | undefined) ?? 'false';
  }
}

/**
 * A read at a texel offset in the rows the read sees: three flips a flipped read's coordinate but
 * not its offset (r187 `GLSLNodeBuilder.js:731`), so a flipped read moves its offset's row back.
 */
class OffsetReadNode extends TslNode {
  constructor(
    private readonly texture: TextureNode,
    private readonly read: (offset: Node) => Node,
    private readonly offset: Node
  ) {
    super();
  }

  override getNodeType(builder: NodeBuilder): string {
    return this.readWith(false).getNodeType(builder);
  }

  override setup(): Node {
    const flip = rowsFlipOf(this.texture);
    if (flip?.isConstNode) return this.readWith(flip.value === true);
    const isFlipped = (flip ?? new ThreeFlipNode(this.texture)) as never;
    return TSL.select(
      isFlipped,
      this.readWith(true) as never,
      this.readWith(false) as never
    ) as unknown as Node;
  }

  private readWith(isNegated: boolean): Node {
    return this.read(new RowsOffsetNode(this.offset, isNegated) as unknown as Node);
  }
}

/** `read` at `offset`, its row moved back where `texture` reads its rows flipped. */
export const offsetRead = (texture: TextureNode, read: (offset: Node) => Node, offset: Node): Node =>
  new OffsetReadNode(texture, read, offset) as unknown as Node;
