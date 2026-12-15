import { rootName, writtenTargets } from '../../language/assignment.js';
import type { CallNode, Expression, FunctionNode } from '../../language/shaderTree.js';
import {
  everyExpression,
  everyExpressionIn,
  everyStatement,
  isCall,
  someIn,
} from '../../language/treeWalk.js';
import type { ComputeProgram } from '../computeProgram.js';

/** The first store whose operands write state, among several: a pass per image drops what they write. */
export function storeWritingState(program: ComputeProgram): CallNode | undefined {
  const functions = program.stage.declarations.filter(
    (declaration): declaration is FunctionNode => declaration.kind === 'function'
  );
  const stores = functions.flatMap(({ body }) => [...everyExpressionIn(body)].filter(isImageStore));
  if (stores.length < 2) return undefined;
  const writers = stateWriters(functions);
  return stores.find((store) => store.operands.some((operand) => writesState(operand, writers)));
}

const isImageStore = (part: Expression): part is CallNode => isCall(part) && part.function === 'imageStore';

/** Whether `expression` assigns, or calls a function that writes state outside its own locals. */
const writesState = (expression: Expression, writers: ReadonlySet<string>) =>
  someIn(
    everyExpression(expression),
    (part) => writtenTargets(part).length > 0 || (isCall(part) && writers.has(part.function))
  );

/** The functions that write a global or store an image, or call one that does, by one walk up the calls. */
function stateWriters(functions: readonly FunctionNode[]): Set<string> {
  const callers = new Map<string, string[]>();
  const pending: string[] = [];
  for (const definition of functions) {
    if (writesOutsideLocals(definition)) pending.push(definition.name);
    for (const part of everyExpressionIn(definition.body))
      if (isCall(part)) {
        const known = callers.get(part.function);
        if (known) known.push(definition.name);
        else callers.set(part.function, [definition.name]);
      }
  }
  const writers = new Set<string>();
  while (pending.length) {
    const name = pending.pop()!;
    if (writers.has(name)) continue;
    writers.add(name);
    pending.push(...(callers.get(name) ?? []));
  }
  return writers;
}

function writesOutsideLocals(definition: FunctionNode): boolean {
  const locals = new Set(definition.arguments.map(({ name }) => name));
  for (const statement of everyStatement(definition.body))
    if (statement.kind === 'declaration') for (const { name } of statement.declarators) locals.add(name);
  return someIn(
    everyExpressionIn(definition.body),
    (part) => isImageStore(part) || writtenTargets(part).some((target) => !locals.has(rootName(target)))
  );
}
