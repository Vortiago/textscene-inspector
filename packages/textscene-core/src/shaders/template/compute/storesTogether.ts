import type { BlockNode, Statement } from '../../language/shaderTree.js';
import { someIn, everyStatement } from '../../language/treeWalk.js';
import { block } from '../../language/lowering/nodes.js';
import { maxOf, minOf } from '../../../godot/math/extremes.js';

const EXITS = new Set(['FLOW_OP_RETURN', 'FLOW_OP_BREAK', 'FLOW_OP_CONTINUE', 'FLOW_OP_DISCARD']);

/** Whether every one of `stores` runs where any does: in one branch of `body`, with no exit between them. */
export function storesRunTogether(stores: readonly Statement[], body: BlockNode): boolean {
  const places = new Map<Statement, { scope: readonly Statement[]; index: number }>();
  placeIn(body, places);
  const found = stores.map((store) => places.get(store));
  const scope = found[0]?.scope;
  if (!scope || found.some((place) => place?.scope !== scope)) return false;
  const indices = found.map((place) => place!.index);
  const between = scope.slice(minOf(indices), maxOf(indices) + 1);
  return !someIn(
    everyStatement(block(between, body.position)),
    (statement) => statement.kind === 'control flow' && EXITS.has(statement.flow)
  );
}

/** Records each statement's branch, a plain block's statements in the branch that holds the block. */
function placeIn(
  branch: BlockNode,
  places: Map<Statement, { scope: readonly Statement[]; index: number }>
): void {
  const scope: Statement[] = [];
  const visit = (statement: Statement): void => {
    if (statement.kind === 'block') return statement.statements.forEach(visit);
    places.set(statement, { scope, index: scope.length });
    scope.push(statement);
    if (statement.kind === 'control flow') statement.blocks.forEach((inner) => placeIn(inner, places));
  };
  branch.statements.forEach(visit);
}
