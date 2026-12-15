import { perObject } from '@textscene/utils/perObject';
import type { Expression } from '../language/shaderTree.js';
import { everyExpressionIn, isCall, someIn } from '../language/treeWalk.js';
import type { ComputeProgram } from './computeProgram.js';

const isAtomic = (name: string) => /^(?:image)?[aA]tomic[A-Z]/.test(name);

/** The variable an atomic's first argument indexes into: `result` of `result.values[i]`. */
function rootOf(expression: Expression): Expression {
  if (expression.kind === 'array element') return rootOf(expression.array);
  if (expression.kind === 'member' || expression.kind === 'field') return rootOf(expression.owner);
  return expression;
}

/** Whether an atomic can return another group's write; without one, groups meet only in unordered races. */
const hasCrossGroupAtomicsIn = (program: ComputeProgram): boolean => {
  const shared = new Set(
    program.stage.declarations.flatMap((declaration) =>
      declaration.kind === 'global' && declaration.qualifiers.words.includes('shared')
        ? declaration.declarators.map((declarator) => declarator.name)
        : []
    )
  );
  return program.stage.declarations.some(
    (declaration) =>
      declaration.kind === 'function' &&
      someIn(everyExpressionIn(declaration.body), (node) => {
        if (!isCall(node) || !isAtomic(node.function)) return false;
        const root = rootOf(node.operands[0]!);
        return !(root.kind === 'variable' && shared.has(root.name));
      })
  );
};

/** Cached for each program: the runner asks twice for each dispatch. */
export const hasCrossGroupAtomics = perObject(hasCrossGroupAtomicsIn);
