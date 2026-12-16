import { writtenTargets } from '../../language/assignment.js';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { isCall, subExpressions } from '../../language/treeWalk.js';
import { atomicOperationOf } from '../glslBuiltIns.js';

/** Whether `call` writes the image or memory at its first operand, which its qualifier, `in`, hides. */
export const writesMemory = (call: CallNode): boolean =>
  call.function === 'imageStore' || atomicOperationOf(call.function) !== undefined;

/** Whether this node itself writes a place or calls a user function, which may write any global. */
export const writesOrCalls = (expression: Expression): boolean =>
  writtenTargets(expression).length > 0 ||
  (isCall(expression) && (expression.row.id === 'OP_CALL' || writesMemory(expression)));

/** Whether any part of an expression may write a place, found once for each node of a tree. */
export class WriteFinder {
  private readonly found = new Map<Expression, boolean>();

  mayWrite(expression: Expression): boolean {
    const known = this.found.get(expression);
    if (known !== undefined) return known;
    let writes = writesOrCalls(expression);
    for (const part of subExpressions(expression)) writes = this.mayWrite(part) || writes;
    this.found.set(expression, writes);
    return writes;
  }
}
