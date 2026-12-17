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
import { writesMemory, writesOrCalls, writesPlace } from '../../template/compute/sideEffects.js';

/** The first store whose operands write state, among several: a pass per image drops what they write. */
export function storeWritingState(program: ComputeProgram): CallNode | undefined {
  const functions = program.stage.declarations.filter(
    (declaration): declaration is FunctionNode => declaration.kind === 'function'
  );
  const stores = functions.flatMap(({ body }) => [...everyExpressionIn(body)].filter(isImageStore));
  if (stores.length < 2) return undefined;
  const writers = stateWriters(functions, globalNamesOf(program));
  return stores.find((store) => store.operands.some((operand) => writesState(operand, writers)));
}

const isImageStore = (part: Expression): part is CallNode => isCall(part) && part.function === 'imageStore';

/** Whether `expression` writes a place or memory, or calls a function that writes outside its locals. */
const writesState = (expression: Expression, writers: ReadonlySet<string>) =>
  someIn(everyExpression(expression), (part) =>
    isCall(part) && part.row.id === 'OP_CALL'
      ? writesPlace(part) || writers.has(part.function)
      : writesOrCalls(part)
  );

/** The functions that write a global or memory, or call one that does, by one walk up the calls. */
function stateWriters(functions: readonly FunctionNode[], globals: ReadonlySet<string>): Set<string> {
  const callers = new Map<string, string[]>();
  const pending: string[] = [];
  for (const definition of functions) {
    if (writesOutsideLocals(definition, globals)) pending.push(definition.name);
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

/** A write to a name that is also a global counts as state: a local shadows it only in its own block. */
function writesOutsideLocals(definition: FunctionNode, globals: ReadonlySet<string>): boolean {
  const locals = new Set(definition.arguments.map(({ name }) => name));
  for (const statement of everyStatement(definition.body))
    if (statement.kind === 'declaration') for (const { name } of statement.declarators) locals.add(name);
  const isLocal = (name: string) => locals.has(name) && !globals.has(name);
  return someIn(
    everyExpressionIn(definition.body),
    (part) =>
      (isCall(part) && writesMemory(part)) ||
      writtenTargets(part).some((target) => !isLocal(rootName(target)))
  );
}

function globalNamesOf(program: ComputeProgram): Set<string> {
  const names = new Set<string>();
  for (const declaration of program.stage.declarations)
    if (declaration.kind === 'global') for (const { name } of declaration.declarators) names.add(name);
  return names;
}
