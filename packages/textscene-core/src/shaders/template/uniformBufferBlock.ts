import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import { SLOT_BYTES, UniformBlockNode, type BlockWordsOf } from '../uniforms/uniformBlock.js';
import { blockLayout, type BlockPacking } from './blockLayout.js';
import { blockValue, type BlockMember } from './blockReader.js';

/** A storage buffer block in a uniform block, as GLES3 holds light_array (canvas_uniforms_inc.glsl:84). */
export class UniformBufferBlock {
  /** The block's instance as the stage reads it: each member by name. */
  readonly value: StructValue;
  readonly node: UniformBlockNode;

  constructor(
    members: readonly BlockMember[],
    packing: BlockPacking,
    structOf: (type: string) => StructNode | undefined,
    elements: number
  ) {
    const sized = members.map(({ isRuntimeSized, ...member }) =>
      isRuntimeSized ? { ...member, arraySize: elements } : member
    );
    const { size } = blockLayout(sized, packing, structOf);
    this.node = new UniformBlockNode(Math.ceil(size / SLOT_BYTES));
    this.value = blockValue(sized, packing, structOf, (index) => this.node.slot(index));
  }

  /** Binds the words `wordsOf` answers before each draw, uploaded once for every draw of a version. */
  readEachDraw(wordsOf: BlockWordsOf): void {
    this.node.wordsOf = wordsOf;
  }
}
