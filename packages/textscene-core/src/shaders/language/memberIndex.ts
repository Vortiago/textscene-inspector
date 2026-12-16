import { perObject } from '@textscene/utils/perObject';

type Members = readonly { readonly name: string }[];

/** Each struct's member indexes by name, built on its first lookup so a lookup is not a scan. */
const indexesOf = perObject(
  (members: Members): ReadonlyMap<string, number> =>
    new Map(members.map((member, index) => [member.name, index]))
);

/**
 * The index of the member named `name`, or -1 for a struct that has none.
 * @canonical The index of a struct member by name
 */
export function memberIndexOf(members: Members, name: string): number {
  return indexesOf(members).get(name) ?? -1;
}
