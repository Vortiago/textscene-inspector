/** A part of a glTF model that is no node. */
export interface TreePart {
  readonly name: string;
  readonly parts: readonly TreePart[];
}

/** The calls of a node handle that a read of the tree's shape makes. */
export interface TreeNode {
  readonly path: string;
  readonly type: string;
  getChildren(): readonly TreeNode[];
  getGlbParts(): readonly TreePart[];
  isInsideTree(): boolean;
}

/** Only a node has children: a Variant is a frozen `{ type, text }`. */
export function isNodeHandle<T>(value: T): value is Extract<T, TreeNode> {
  return typeof value === 'object' && value !== null && 'getChildren' in value;
}
