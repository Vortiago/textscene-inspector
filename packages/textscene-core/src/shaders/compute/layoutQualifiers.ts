import type { ConstantNode, Expression } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import type { GlobalQualifiers } from '../template/templateTree.js';
import { ComputeRefusal } from './computeRefusal.js';

/** The last of a repeated name wins (ParseHelper.cpp:6338). */
const layoutValue = (qualifiers: GlobalQualifiers, name: string): Expression | undefined =>
  qualifiers.layout.filter((entry) => entry.name === name).at(-1)?.value;

/** A layout value is a constant expression the parser folds; a specialisation constant there is not. */
export function layoutNumber(
  qualifiers: GlobalQualifiers,
  name: string,
  position: SourcePosition
): number | undefined {
  const value = layoutValue(qualifiers, name);
  if (value === undefined) return undefined;
  if (value.kind !== 'constant')
    throw new ComputeRefusal(
      'unsupported',
      `expected a constant for layout ${name}, found an expression`,
      position
    );
  return Number((value as ConstantNode).values[0]);
}
