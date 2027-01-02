import type * as THREE from 'three';
import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import { SLOT_BYTES, UniformBlockNode, type BlockWordsOf } from '../uniforms/uniformBlock.js';
import { blockLayout, type BlockPacking, type PlacedMember } from './blockLayout.js';
import { blockValue, type BlockMember } from './blockReader.js';

/** The slots of an element of the unsized array when whole, so a read indexes it once (canvas.glsl:774). */
function rowSlotsOf(array: PlacedMember | undefined): number {
  if (!array || array.stride % SLOT_BYTES !== 0) return 1;
  return array.stride / SLOT_BYTES;
}

/** A storage buffer block in a uniform block, as GLES3 holds light_array (canvas_uniforms_inc.glsl:84). */
export class UniformBufferBlock {
  /** The block's instance as the stage reads it: each member by name. */
  readonly value: StructValue;
  readonly node: UniformBlockNode;
  /** One member's record when a pass packs all its draws before it starts. */
  recordOf?: (member: THREE.Object3D) => Uint32Array;

  constructor(
    members: readonly BlockMember[],
    packing: BlockPacking,
    structOf: (type: string) => StructNode | undefined,
    elements: number
  ) {
    const sized = members.map(({ isRuntimeSized, ...member }) =>
      isRuntimeSized ? { ...member, arraySize: elements } : member
    );
    const layout = blockLayout(sized, packing, structOf);
    const rowSlots = rowSlotsOf(layout.members.find((_, index) => members[index]!.isRuntimeSized));
    const slots = Math.ceil(layout.size / SLOT_BYTES / rowSlots) * rowSlots;
    this.node = new UniformBlockNode(slots, rowSlots);
    this.value = blockValue(sized, packing, structOf, (index, row) => this.node.slot(index, row));
  }

  /** Binds the words `wordsOf` answers before each draw, uploaded once for every draw of a version. */
  readEachDraw(wordsOf: BlockWordsOf): void {
    this.node.wordsOf = wordsOf;
  }

  /** As `readEachDraw`, where a run of fewer draws than the array holds fills it in part. */
  readEachRun(wordsOf: BlockWordsOf): void {
    this.readEachDraw(wordsOf);
    this.node.takesShortWords = true;
  }
}
