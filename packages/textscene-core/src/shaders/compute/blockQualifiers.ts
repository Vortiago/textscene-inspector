import { MisplacedMemberError, type BlockPacking, type MatrixOrder } from '../template/blockLayout.js';
import type { DefaultLayoutNode, GlobalQualifiers, InterfaceBlockNode } from '../template/templateTree.js';
import type { StructNode } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { ComputeRefusal } from './computeRefusal.js';
import { structType, type MemoryType } from './cpu/memory.js';
import { hasLayout, lastLayoutOf, layoutNumber } from './layoutQualifiers.js';

/** The packing and the matrix order that a default layout gives the blocks declared after it. */
export interface BlockDefaults {
  readonly packing?: BlockPacking;
  readonly order?: MatrixOrder;
}

/** Each block storage keeps its own defaults: `layout(row_major) uniform;` leaves the buffer blocks alone. */
export interface StorageDefaults {
  readonly uniform: BlockDefaults;
  readonly buffer: BlockDefaults;
}

export const NO_DEFAULTS: StorageDefaults = { uniform: {}, buffer: {} };

const PACKINGS = ['std140', 'std430'] as const;
const MATRIX_ORDERS = ['row_major', 'column_major'] as const;
const BLOCK_MEMBER_LAYOUTS: readonly string[] = [...MATRIX_ORDERS, 'offset', 'align'];

type Structs = (type: string) => StructNode | undefined;

const refuse = (message: string, position: SourcePosition): never => {
  throw new ComputeRefusal('compile error', message, position);
};

/** The defaults once `declaration` is read: a `uniform` or `buffer` default replaces what it names. */
export function defaultsAfter(declaration: DefaultLayoutNode, defaults: StorageDefaults): StorageDefaults {
  const { qualifiers, position } = declaration;
  const storage = (['uniform', 'buffer'] as const).find((word) => qualifiers.words.includes(word));
  if (!storage) return defaults;
  if (hasLayout(qualifiers, 'offset') || hasLayout(qualifiers, 'align'))
    refuse(
      "'layout qualifier' : cannot use offset or align qualifiers in a default qualifier declaration (declaration with no type)",
      position
    );
  if (hasLayout(qualifiers, 'binding'))
    refuse("'binding' : cannot declare a default, include a type or full declaration", position);
  if (hasLayout(qualifiers, 'push_constant'))
    refuse("'push_constant' : cannot declare a default, can only be used on a block", position);
  const packing = lastLayoutOf(qualifiers, PACKINGS);
  const order = lastLayoutOf(qualifiers, MATRIX_ORDERS);
  return {
    ...defaults,
    [storage]: { ...defaults[storage], ...(packing ? { packing } : {}), ...(order ? { order } : {}) },
  };
}

/** The alignment a layout names: glslang takes a power of 2 only. */
function alignOf(qualifiers: GlobalQualifiers, position: SourcePosition): number | undefined {
  const align = layoutNumber(qualifiers, 'align', position);
  if (align !== undefined && (align < 1 || (align & (align - 1)) !== 0))
    refuse("'align' : must be a power of 2", position);
  return align;
}

/** The layout of a block's members: its packing, matrix order, and each member's offset and align. */
export function blockLayoutOf(
  block: InterfaceBlockNode,
  defaults: BlockDefaults,
  fallbackPacking: BlockPacking,
  structOf: Structs
): MemoryType & { kind: 'struct' } {
  const { qualifiers, position } = block;
  if (block.arraySize !== undefined)
    throw new ComputeRefusal(
      'unsupported',
      `expected one block ${block.blockName}, found an array of blocks`,
      position
    );
  if (hasLayout(qualifiers, 'offset'))
    refuse("'offset' : only applies to block members, not blocks", position);
  // A push constant block takes std430 whatever the default says (glslang ParseHelper.cpp).
  const packing =
    lastLayoutOf(qualifiers, PACKINGS) ??
    (hasLayout(qualifiers, 'push_constant') ? 'std430' : (defaults.packing ?? fallbackPacking));
  const order = lastLayoutOf(qualifiers, MATRIX_ORDERS) ?? defaults.order ?? 'column_major';
  const blockAlign = alignOf(qualifiers, position);
  const members = block.members
    .filter((member) => member.kind === 'block member')
    .map((member) => {
      const other = member.qualifiers.layout.find(({ name }) => !BLOCK_MEMBER_LAYOUTS.includes(name));
      if (other)
        throw new ComputeRefusal(
          'unsupported',
          `expected no layout but offset, align, row_major or column_major on block member ${member.name}, found ${other.name}`,
          member.position
        );
      const matrixOrder = lastLayoutOf(member.qualifiers, MATRIX_ORDERS);
      const offset = layoutNumber(member.qualifiers, 'offset', member.position);
      const align = alignOf(member.qualifiers, member.position) ?? blockAlign;
      return {
        ...member,
        ...(matrixOrder ? { matrixOrder } : {}),
        ...(offset === undefined ? {} : { offset }),
        ...(align === undefined ? {} : { align }),
      };
    });
  try {
    return structType(members, packing, structOf, order);
  } catch (error) {
    if (!(error instanceof MisplacedMemberError)) throw error;
    const member = members.find(({ name }) => name === error.memberName)!;
    return refuse(
      `'offset' : must be a multiple of the member's alignment (layout offset = ${error.offset} | member alignment = ${error.alignment})`,
      member.position
    );
  }
}
