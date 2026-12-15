import type { ConstantNode, Expression } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import type { GlobalQualifiers } from '../template/templateTree.js';
import { ComputeRefusal } from './computeRefusal.js';

const layoutValue = (qualifiers: GlobalQualifiers, name: string): Expression | undefined =>
  qualifiers.layout.find((entry) => entry.name === name)?.value;

export const hasLayout = (qualifiers: GlobalQualifiers, name: string): boolean =>
  qualifiers.layout.some((entry) => entry.name === name);

/** The last of `names` that the layout holds: glslang lets the last of two rival qualifiers win. */
export function lastLayoutOf<Name extends string>(
  qualifiers: GlobalQualifiers,
  names: readonly Name[]
): Name | undefined {
  const matching = qualifiers.layout.filter(({ name }) => (names as readonly string[]).includes(name));
  return matching.at(-1)?.name as Name | undefined;
}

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
