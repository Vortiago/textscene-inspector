import { writtenNames } from '../../language/assignment.js';
import { block } from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode, Scalar, Statement } from '../../language/shaderTree.js';
import { statementBlocks } from '../../language/treeWalk.js';
import { isStore } from './computeCalls.js';
import { remember, valueOf, withLocalIds } from './knownScalars.js';

/** The one invocation of a group that can reach a store of `main`, or nothing for none or several. */
export function soleStoringLocal(main: FunctionNode, [x, y, z]: readonly [number, number, number]) {
  let sole: number | undefined;
  for (let local = 0; local < x * y * z; local++) {
    const ids = [local % x, Math.floor(local / x) % y, Math.floor(local / (x * y))] as const;
    if (!canStore(main.body.statements, new Map(), ids, local)) continue;
    if (sole !== undefined) return undefined;
    sole = local;
  }
  return sole;
}

/** Whether a run of `statements` can reach a store: only a condition the local ids settle rules one out. */
function canStore(
  statements: readonly Statement[],
  known: Map<string, Scalar>,
  ids: readonly [number, number, number],
  local: number
): boolean {
  for (const statement of statements) {
    if (isStore(statement)) return true;
    const blocks = statementBlocks(statement);
    if (blocks.length === 0) {
      remember(withLocalIds(statement, ids, local), known);
      continue;
    }
    const taken = takenBlocks(statement, known, ids, local);
    if (taken.some((inner) => canStore(inner.statements, new Map(known), ids, local))) return true;
    for (const name of writtenNames(block([statement], statement.position))) known.delete(name);
  }
  return false;
}

/** The blocks of `statement` a run can enter: an `if` whose condition the ids settle enters one. */
function takenBlocks(
  statement: Statement,
  known: ReadonlyMap<string, Scalar>,
  ids: readonly [number, number, number],
  local: number
) {
  const blocks = statementBlocks(statement);
  if (statement.kind !== 'control flow' || statement.flow !== 'FLOW_OP_IF') return blocks;
  const condition = withLocalIds(statement.expressions[0]!, ids, local) as Expression;
  const value = valueOf(condition, known);
  if (value === true) return blocks.slice(0, 1);
  if (value === false) return blocks.slice(1);
  return blocks;
}
