import { int } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import { UniformBlockNode, type BlockWordsOf } from '../uniforms/uniformBlock.js';
import { blockLayout, type BlockPacking } from './blockLayout.js';
import { blockValue, SLOT_WORDS, type BlockMember } from './blockReader.js';

const SLOT_BYTES = SLOT_WORDS * 4;

/**
 * A storage buffer block read from a uniform block, with `elements` elements in its array of no size.
 * Godot's GLES3 canvas declares `light_array` so (`canvas_uniforms_inc.glsl:84`), uploaded once a render.
 */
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
    this.value = blockValue(sized, packing, structOf, (index) =>
      this.node.slot(typeof index === 'number' ? (int(index) as unknown as Node) : index)
    );
  }

  /** Binds the words `wordsOf` answers before each draw, uploaded once for every draw of a version. */
  readEachDraw(wordsOf: BlockWordsOf): void {
    this.node.wordsOf = wordsOf;
  }
}
