import { int, notEqual, uint, uintBitsToFloat } from 'three/tsl';
import { chained, tsl } from '../language/compositeParts.js';
import type { Node } from 'three/webgpu';
import { CONSTRUCTORS } from '../language/emitConstant.js';
import type { ArrayValue, Value } from '../language/emitValue.js';
import type { StructMember } from '../language/shaderTree.js';
import { shapeOf, type ScalarKind, type ValueType } from '../language/types.js';
import { blockLayout } from '../template/blockLayout.js';
import type { Lanes } from './uniformLanes.js';
import { BlockWords, SLOT_BYTES, UniformBlockNode } from './uniformBlock.js';

/** A uniform node of the emitted shader, which takes the lanes of `uniformLanes`. */
export interface UniformValue {
  /** The value a function reads, a node or an array of nodes. */
  readonly value: Value;
  write(lanes: Lanes): void;
}

const FLOAT_BITS = new Float32Array(1);
const UINT_BITS = new Uint32Array(FLOAT_BITS.buffer);

/** The 32 bits of a lane, as the GPU reads the lane back. */
export function laneBits(scalar: ScalarKind, lane: number): number {
  if (scalar !== 'float') return lane >>> 0;
  FLOAT_BITS[0] = lane;
  return UINT_BITS[0]!;
}

/** The lane a shader reads back from its bits. */
export const LANE_OF_BITS: Readonly<Record<ScalarKind, (bits: Node) => Node>> = {
  float: (bits) => tsl(uintBitsToFloat)(bits),
  int: (bits) => tsl(int)(bits),
  uint: (bits) => bits,
  bool: (bits) => tsl(notEqual)(bits, uint(0) as unknown as Node),
};

const SLOT_LANES = ['x', 'y', 'z', 'w'] as const;

/** The slot of column `column` of element `element`, past `base`: an element has one slot per column. */
function slotOf(element: Node | number, columns: number, column: number, base: number): Node | number {
  if (typeof element === 'number') return base + element * columns + column;
  const start = columns === 1 ? element : chained(element).mul(int(columns) as unknown as Node);
  const offset = base + column;
  return offset === 0 ? start : chained(start).add(int(offset) as unknown as Node);
}

const LANE_BYTES = 4;

/**
 * A node per uniform in one block at Godot's offsets (`shader_compiler.cpp:656`), uploaded on change.
 * @notPerFrame a material builds its uniform nodes once
 */
export function materialBits(uniforms: readonly StructMember[]): UniformValue[] {
  const { members: placed, size } = blockLayout(uniforms, 'std140', () => undefined);
  if (size === 0) return [];
  const node = new UniformBlockNode(size / SLOT_BYTES);
  const words = new BlockWords(node.slots);
  node.wordsOf = () => words;
  return placed.map(({ offset, type, arraySize = 0 }) => bitsUniform(node, words, offset, type, arraySize));
}

/** A uniform of `type` at byte `offset` of `node`. A matrix column and an array element start a slot. */
function bitsUniform(
  node: UniformBlockNode,
  words: BlockWords,
  offset: number,
  type: ValueType,
  arraySize: number
): UniformValue {
  const { scalar, lanes, columns = 1 } = shapeOf(type)!;
  const rows = lanes / columns;
  const first = Math.floor(offset / SLOT_BYTES);
  const firstLane = (offset % SLOT_BYTES) / LANE_BYTES;
  const column = (element: Node | number, index: number): Node => {
    const bits = node.element(slotOf(element, columns, index, first) as Node) as unknown as Record<
      string,
      Node
    >;
    const parts = SLOT_LANES.slice(firstLane, firstLane + rows).map((lane) =>
      LANE_OF_BITS[scalar](bits[lane]!)
    );
    return rows === 1 ? parts[0]! : CONSTRUCTORS[columns === 1 ? type : `vec${rows}`]!(...parts);
  };
  const element = (index: Node | number): Node => {
    const parts = Array.from({ length: columns }, (_, columnIndex) => column(index, columnIndex));
    return columns === 1 ? parts[0]! : CONSTRUCTORS[type]!(...parts);
  };
  const value: Value =
    arraySize > 0 ? ({ kind: 'array', count: arraySize, element } as ArrayValue) : element(0);
  const slots = Math.max(1, arraySize) * columns;
  return {
    value,
    /** @perFrame */
    write: (values) => {
      let isChanged = false;
      for (let slot = 0; slot < slots; slot++)
        for (let row = 0; row < rows; row++)
          isChanged =
            words.setWord(
              (first + slot) * SLOT_LANES.length + firstLane + row,
              laneBits(scalar, values[slot * rows + row]!)
            ) || isChanged;
      if (isChanged) words.version += 1;
    },
  };
}
