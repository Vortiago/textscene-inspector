import { operator } from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode } from '../../language/shaderTree.js';
import {
  isCall,
  subExpressions,
  withExpressionsMapped,
  withSubExpressions,
} from '../../language/treeWalk.js';
import { isSamplerType, isTextureType } from '../../language/types.js';
import type { TemplateStageNode } from '../templateTree.js';
import { scalar } from './computeCalls.js';

/** GLSL ES 3.00 indexes a sampler array by a constant only (4.1.7.1). */
export function withConstantTextureIndices(stage: TemplateStageNode, main: FunctionNode): FunctionNode {
  const sizes = textureArraySizes(stage);
  if (sizes.size === 0) return main;
  const body = withExpressionsMapped(main.body, (expression) =>
    isCall(expression) ? withConstantIndices(expression, sizes) : expression
  );
  return { ...main, body };
}

/** `call` chosen among its constant elements, for each texture array it reads at a computed index. */
function withConstantIndices(call: Expression, sizes: ReadonlyMap<string, number>): Expression {
  const read = computedElement(call, sizes);
  if (!read) return call;
  const position = call.position;
  const asElement = (index: number) =>
    withConstantIndices(
      replaced(call, read, { ...read, index: scalar(read.index.type, index, position) }),
      sizes
    );
  let chosen: Expression = asElement(read.size - 1);
  for (let index = read.size - 2; index >= 0; index -= 1) {
    const isIndex = operator('OP_EQUAL', [read.index, scalar(read.index.type, index, position)], position);
    chosen = operator('OP_SELECT_IF', [isIndex, asElement(index), chosen], position);
  }
  return chosen;
}

type ArrayRead = Expression & { kind: 'array element' } & { readonly size: number };

function textureArraySizes(stage: TemplateStageNode): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const part of stage.declarations)
    if (part.kind === 'global' && (isTextureType(part.type) || isSamplerType(part.type)))
      for (const { name, arraySize } of part.declarators) if (arraySize) sizes.set(name, arraySize);
  return sizes;
}

/** The element of a texture array at a computed index that `call` reads, through a sampler's construction. */
function computedElement(call: Expression, sizes: ReadonlyMap<string, number>): ArrayRead | undefined {
  for (const operand of subExpressions(call)) {
    const parts = operand.kind === 'operator' && operand.op === 'OP_CONSTRUCT' ? operand.operands : [operand];
    for (const part of parts) {
      if (part.kind !== 'array element' || part.array.kind !== 'variable' || part.index.kind === 'constant')
        continue;
      const size = sizes.get(part.array.name);
      if (size !== undefined) return { ...part, size };
    }
  }
  return undefined;
}

/** `expression` with the node `from` replaced by `to`, at any depth. */
function replaced(expression: Expression, from: Expression, to: Expression): Expression {
  if (sameNode(expression, from)) return to;
  return withSubExpressions(expression, (part) => replaced(part, from, to));
}

const sameNode = (a: Expression, b: Expression) =>
  a.kind === 'array element' && b.kind === 'array element' && a.array === b.array && a.index === b.index;
