import { operator, variable } from '../../language/lowering/nodes.js';
import type { Expression } from '../../language/shaderTree.js';
import { everyExpressionIn, withExpressionsMapped } from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { asInt, scalar } from './computeCalls.js';

/** A shared array of arrays: its name, its element type and its sizes, outermost first. */
interface NestedArray {
  readonly name: string;
  readonly elementType: string;
  readonly sizes: readonly number[];
}

/**
 * `stage` with each shared array of arrays declared as one array of its elements, read row-major,
 * so the passes of a shared array see one index (`float depth_buffer[4][8][8]`, `vec4 cache[16][16]`).
 */
export function withFlatSharedArrays(stage: TemplateStageNode): TemplateStageNode {
  const nested = stage.declarations.flatMap(nestedArraysOf);
  if (nested.length === 0) return stage;
  return { ...stage, declarations: stage.declarations.map((part) => flattened(part, nested)) };
}

function nestedArraysOf(part: TemplateDeclaration): NestedArray[] {
  if (part.kind !== 'global' || !part.qualifiers.words.includes('shared')) return [];
  const inner = [...part.type.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  if (inner.length === 0) return [];
  const elementType = part.type.replace(/\[.*$/, '');
  return part.declarators.map(({ name, arraySize }) => ({
    name,
    elementType,
    sizes: [arraySize!, ...inner],
  }));
}

function flattened(part: TemplateDeclaration, nested: readonly NestedArray[]): TemplateDeclaration {
  if (part.kind === 'global') return flatGlobal(part, nested);
  if (part.kind !== 'function') return part;
  const body = withExpressionsMapped(part.body, (expression) => flatElement(expression, nested));
  for (const expression of everyExpressionIn(body)) refuseInnerArrayRead(expression, nested);
  return { ...part, body };
}

function flatGlobal(global: GlobalNode, nested: readonly NestedArray[]): GlobalNode {
  const array = nested.find(({ name }) => global.declarators.some((declarator) => declarator.name === name));
  if (!array) return global;
  const declarators = global.declarators.map((declarator) => ({ ...declarator, arraySize: lengthOf(array) }));
  return { ...global, type: array.elementType, declarators };
}

const lengthOf = ({ sizes }: NestedArray) => sizes.reduce((product, size) => product * size, 1);

/** `expression` as an element of its flat array, where it names an element of a nested one by every index. */
function flatElement(expression: Expression, nested: readonly NestedArray[]): Expression {
  if (expression.kind !== 'array element') return expression;
  const indices: Expression[] = [];
  let root: Expression = expression;
  while (root.kind === 'array element') {
    indices.unshift(root.index);
    root = root.array;
  }
  const array = root.kind === 'variable' && nested.find(({ name }) => name === root.name);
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

function refuseInnerArrayRead(expression: Expression, nested: readonly NestedArray[]): void {
  if (expression.kind !== 'array element' || !expression.arraySize) return;
  const { array } = expression;
  if (array.kind === 'variable' && nested.some(({ name }) => name === array.name))
    throw new Error(
      `expected an element of the shared array ${array.name} at line ${expression.position.line}, found a read of an inner array`
    );
}
