import type { GlobalQualifiers } from './templateTree.js';

/**
 * Whether the qualifiers hold the layout entry `name`.
 *
 * @canonical Whether a declaration's layout holds an entry
 */
export const hasLayout = (qualifiers: GlobalQualifiers, name: string): boolean =>
  qualifiers.layout.some((entry) => entry.name === name);

/**
 * The last of `names` that the layout holds: glslang lets the last of two rival qualifiers win.
 *
 * @canonical The winning one of rival layout qualifiers
 */
export function lastLayoutOf<Name extends string>(
  qualifiers: GlobalQualifiers,
  names: readonly Name[]
): Name | undefined {
  // eslint-disable-next-line work/no-nested-scan -- names holds the two or three rival ids of one family
  const matching = qualifiers.layout.filter(({ name }) => (names as readonly string[]).includes(name));
  return matching.at(-1)?.name as Name | undefined;
}
