import { perObject } from '@textscene/utils/perObject';
import { rootName } from '../language/assignment.js';
import { everyExpressionIn, isCall, someIn } from '../language/treeWalk.js';
import { atomicOperationOf } from '../template/glslBuiltIns.js';
import type { ComputeProgram } from './computeProgram.js';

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
        if (!isCall(node) || !atomicOperationOf(node.function)) return false;
        return !shared.has(rootName(node.operands[0]!));
      })
  );
};

/** Cached for each program: the runner asks twice for each dispatch. */
export const hasCrossGroupAtomics = perObject(hasCrossGroupAtomicsIn);
