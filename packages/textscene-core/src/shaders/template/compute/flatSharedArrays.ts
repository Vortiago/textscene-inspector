import { operator, variable } from '../../language/lowering/nodes.js';
import type { Expression } from '../../language/shaderTree.js';
import { everyExpressionIn, withExpressionsMapped } from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { asInt, scalar } from './computeCalls.js';
import { baseTypeOf } from '../glslTypes.js';
import { isSharedGlobal } from './sharedArrays.js';

/** A shared array of arrays: its name, its element type and its sizes, outermost first. */
interface NestedArray {
  readonly name: string;
  readonly elementType: string;
  readonly sizes: readonly number[];
}

type NestedArrays = ReadonlyMap<string, NestedArray>;

/** `stage` with each shared array of arrays flattened to one row-major array, so passes see one index. */
export function withFlatSharedArrays(stage: TemplateStageNode): TemplateStageNode {
  const nested = new Map(stage.declarations.flatMap(nestedArraysOf).map((array) => [array.name, array]));
  if (nested.size === 0) return stage;
  return { ...stage, declarations: stage.declarations.map((part) => flattened(part, nested)) };
}

function nestedArraysOf(part: TemplateDeclaration): NestedArray[] {
  if (!isSharedGlobal(part)) return [];
  const inner = [...part.type.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  if (inner.length === 0) return [];
  const elementType = baseTypeOf(part.type);
  return part.declarators.map(({ name, arraySize }) => ({
    name,
    elementType,
    sizes: [arraySize!, ...inner],
  }));
}

function flattened(part: TemplateDeclaration, nested: NestedArrays): TemplateDeclaration {
  if (part.kind === 'global') return flatGlobal(part, nested);
  if (part.kind !== 'function') return part;
  const body = withExpressionsMapped(part.body, (expression) => flatElement(expression, nested));
  for (const expression of everyExpressionIn(body)) refuseInnerArrayRead(expression, nested);
  return { ...part, body };
}

function flatGlobal(global: GlobalNode, nested: NestedArrays): GlobalNode {
  const array = global.declarators.map(({ name }) => nested.get(name)).find((each) => each !== undefined);
  if (!array) return global;
  const declarators = global.declarators.map((declarator) => ({ ...declarator, arraySize: lengthOf(array) }));
  return { ...global, type: array.elementType, declarators };
}

const lengthOf = ({ sizes }: NestedArray) => sizes.reduce((product, size) => product * size, 1);

/** `expression` as an element of its flat array, where it names an element of a nested one by every index. */
function flatElement(expression: Expression, nested: NestedArrays): Expression {
  if (expression.kind !== 'array element') return expression;
  const indices: Expression[] = [];
  let root: Expression = expression;
  while (root.kind === 'array element') {
    indices.unshift(root.index);
    root = root.array;
  }
  const array = root.kind === 'variable' && nested.get(root.name);
  if (!array || indices.length !== array.sizes.length) return expression;
  const at = expression.position;
  const index = indices
    .map(asInt)
    .reduce((outer, inner, depth) =>
      operator('OP_ADD', [operator('OP_MUL', [outer, scalar('int', array.sizes[depth]!, at)], at), inner], at)
    );
  const flat = variable(array.name, array.elementType, root.position, lengthOf(array));
  return { kind: 'array element', type: array.elementType, array: flat, index, position: at };
}

function refuseInnerArrayRead(expression: Expression, nested: NestedArrays): void {
  if (expression.kind !== 'array element' || !expression.arraySize) return;
  const { array } = expression;
  if (array.kind === 'variable' && nested.has(array.name))
    throw new Error(
      `expected an element of the shared array ${array.name} at line ${expression.position.line}, found a read of an inner array`
    );
}
