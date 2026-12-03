import type { ShaderNode } from '../language/shaderTree.js';

/** Whether any `emit_subparticle` call's answer is read, so the step must give Godot's false when full. */
export function readsEmitResult(tree: ShaderNode): boolean {
  return tree.functions.some((fn) => fn.body.statements.some((statement) => readsBelow(statement, true)));
}

// A call that stands as a statement drops its answer, so only a call below another node reads it.
function readsBelow(node: unknown, isStatement: boolean): boolean {
  if (Array.isArray(node)) return node.some((each) => readsBelow(each, false));
  if (typeof node !== 'object' || node === null) return false;
  const record = node as { kind?: string; rname?: string; statements?: unknown };
  if (record.kind === 'operator' && record.rname === 'emit_subparticle' && !isStatement) return true;
  if (record.kind === 'block')
    return (record.statements as unknown[]).some((statement) => readsBelow(statement, true));
  return Object.values(node).some((child) => readsBelow(child, false));
}
