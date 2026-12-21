import { writtenTargets } from '../assignment.js';
import { treeOf } from '../parsedTree.testkit.js';
import { printExpression, printShader } from '../printer.js';
import type { Expression, FunctionNode, ShaderNode, StructOf } from '../shaderTree.js';
import { treeFault } from '../treeCheck.js';
import { everyExpression, everyExpressionIn, isCall, someIn } from '../treeWalk.js';
import { FreshNames } from './freshNames.js';

type Lowering = (definition: FunctionNode, names: FreshNames, structOf: StructOf) => FunctionNode;

/** Lower the last function and check it with all of its dependencies in scope. */
export function loweredShader(lower: Lowering, source: string): ShaderNode {
  const shader = treeOf(source);
  const definition = shader.functions.at(-1)!;
  const lowered = lower(definition, new FreshNames(definition), (type) =>
    shader.structs.find((s) => s.name === type)
  );
  const tree = { ...shader, functions: [...shader.functions.slice(0, -1), lowered] };
  const fault = treeFault(tree);
  if (fault !== undefined)
    throw new Error(`expected a lowered tree that passes the tree check, got ${fault}`);
  return tree;
}

/** The functions before the last pass the tree check but are left out of the text. */
export function loweredText(lower: Lowering, source: string): string {
  const tree = loweredShader(lower, source);
  const last = tree.functions.length - 1;
  return printShader({
    ...tree,
    order: tree.order.filter((entry) => entry.kind !== 'function' || entry.index === last),
  });
}

const printed = (value: Expression) => printExpression(value).replace(/\s/g, '');

/** Include the value of the first step itself, as in an index saved from `i++`. */
function savedBeforeWrite(definition: FunctionNode) {
  const saved = new Map<string, string>();
  for (const statement of definition.body.statements) {
    if (statement.kind !== 'declaration') break;
    for (const { name, value } of statement.declarators) {
      if (!value) continue;
      saved.set(name, printed(value));
      if (someIn(everyExpression(value), (part) => writtenTargets(part).length > 0)) return saved;
    }
  }
  return saved;
}

/** Follow the inputs of a single call in a straight-line function, independent of temporary names. */
export function callInputs(definition: FunctionNode, name: string) {
  const expressions = [...everyExpressionIn(definition.body)];
  const calls = expressions.filter(isCall).filter((call) => call.function === name);
  if (calls.length !== 1) throw new Error(`expected one call to ${name}, found ${calls.length}`);
  const { operands } = calls[0]!;
  const saved = savedBeforeWrite(definition);
  const savedFrom = (input: Expression) => (input.kind === 'variable' ? saved.get(input.name) : undefined);
  return {
    inputs: operands.map(printed),
    writes: expressions.flatMap(writtenTargets).map(printed),
    saved: (index: number) => savedFrom(operands[index]!),
    indexed(index: number) {
      const input = operands[index]!;
      if (input.kind !== 'array element')
        throw new Error(`expected an indexed argument, got ${printed(input)}`);
      return { array: printed(input.array), savedIndex: savedFrom(input.index) };
    },
  };
}

/** `lines` as a function's text: a tab per level of the array they nest in. */
export function text(...lines: readonly (string | readonly unknown[])[]): string {
  const indented = (items: readonly unknown[], depth: number): string[] =>
    items.flatMap((item) =>
      Array.isArray(item) ? indented(item, depth + 1) : [`${'\t'.repeat(depth)}${item}`]
    );
  return indented(lines, 0).join('\n');
}
