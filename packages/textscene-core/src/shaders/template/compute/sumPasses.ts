import { assign, block, declaration, operator, variable } from '../../language/lowering/nodes.js';
import { FreshNames } from '../../language/lowering/freshNames.js';
import { rewriteFunction } from '../../language/lowering/rewrite.js';
import type { CallNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { everyExpression, everyStatement, isCall, statementExpressions } from '../../language/treeWalk.js';
import { constructed, glslCall, isStore, lane, scalar } from './computeCalls.js';

/** A storage buffer member a stage adds into with `atomicAdd`. */
export interface SummedMember {
  readonly buffer: string;
  readonly member: string;
}

/** The image of each invocation's own adds into `summed`, which a reduction then sums to one texel. */
export const sumImageName = ({ buffer, member }: SummedMember) => `compute_sum_${buffer}_${member}`;

const isAtomicAdd = (expression: Expression): expression is CallNode =>
  expression.kind === 'operator' && isCall(expression) && expression.function === 'atomicAdd';

function summedMemberOf(add: CallNode): SummedMember {
  const place = add.operands[0]!;
  if (place.kind !== 'field' || place.owner.kind !== 'variable')
    throw new Error(
      `expected atomicAdd into a buffer member, got ${place.kind} at line ${add.position.line}`
    );
  return { buffer: place.owner.name, member: place.name };
}

/** Each buffer member `main` adds into, refusing an add whose result the stage reads. */
export function summedMembersOf(main: FunctionNode): SummedMember[] {
  const summed = new Map<string, SummedMember>();
  for (const statement of everyStatement(main.body)) {
    if (isAtomicAdd(statement as Expression)) {
      const member = summedMemberOf(statement as CallNode);
      summed.set(sumImageName(member), member);
      continue;
    }
    for (const expression of statementExpressions(statement)) {
      for (const part of everyExpression(expression)) {
        if (isAtomicAdd(part))
          throw new Error(
            `expected the result of atomicAdd to go unread, as a sum of texels gives none, at line ${part.position.line}`
          );
      }
    }
  }
  return [...summed.values()];
}

/** `main` keeping only its adds into `summed`, totalled and stored at the invocation's own texel. */
export function sumMain(main: FunctionNode, summed: SummedMember): FunctionNode {
  const at = main.position;
  const image = sumImageName(summed);
  const total = variable(new FreshNames(main).next('sum'), 'float', at);
  const addsOnly = rewriteFunction(main, (statement): Statement | readonly Statement[] => {
    if (isStore(statement)) return [];
    if (!isAtomicAdd(statement as Expression)) return statement;
    const add = statement as CallNode;
    if (sumImageName(summedMemberOf(add)) !== image) return [];
    const added = constructed('float', [add.operands[1]!], add.position);
    return assign(total, operator('OP_ADD', [total, added], add.position));
  });
  const texel = constructed('ivec2', [lane(variable('gl_GlobalInvocationID', 'uvec3', at), 'xy')], at);
  const colour = constructed('vec4', [total, ...[0, 0, 0].map((value) => scalar('float', value, at))], at);
  const store = glslCall('imageStore', [variable(image, 'image2D', at), texel, colour], at);
  const start = declaration(total.name, 'float', scalar('float', 0, at), at);
  return { ...addsOnly, body: block([start, ...addsOnly.body.statements, store], at) };
}

/** `main` with no add, so the passes of its images read the same body. */
export function withoutAdds(main: FunctionNode): FunctionNode {
  return rewriteFunction(main, (statement) => (isAtomicAdd(statement as Expression) ? [] : statement));
}
