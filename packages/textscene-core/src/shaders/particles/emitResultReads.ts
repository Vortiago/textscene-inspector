import type { BlockNode, ShaderNode } from '../language/shaderTree.js';

/** Whether any `emit_subparticle` call's answer is read, so the step must give Godot's false when full. */
export function readsEmitResult(tree: ShaderNode): boolean {
  return tree.functions.some((fn) => fn.body.statements.some((statement) => readsBelow(statement, true)));
}

// A call that stands as a statement drops its answer, so only a call below another node reads it.
function readsBelow(node: unknown, isStatement: boolean): boolean {
  if (Array.isArray(node)) return node.some((each) => readsBelow(each, false));
  if (typeof node !== 'object' || node === null) return false;
  const record = node as {
    kind?: string;
    rname?: string;
    statements?: unknown;
    flow?: string;
    blocks?: unknown;
  };
  if (record.kind === 'operator' && record.rname === 'emit_subparticle' && !isStatement) return true;
  if (record.kind === 'control flow' && record.flow === 'FLOW_OP_FOR')
    return readsInFor(record.blocks as BlockNode[]);
  if (record.kind === 'block')
    return (record.statements as unknown[]).some((statement) => readsBelow(statement, true));
  return Object.values(node).some((child) => readsBelow(child, false));
}

// A `for` holds its conditions as the statements of a block, and the loop reads each one.
function readsInFor([init, conditions, steps, body]: BlockNode[]): boolean {
  return (
    [init, steps, body].some((block) => readsBelow(block, true)) || readsBelow(conditions!.statements, false)
  );
}
