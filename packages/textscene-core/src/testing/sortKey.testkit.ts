import { describe, expect, it } from 'vitest';

/** One field of a sort key: two values, `first` the one Godot draws first, and the line that holds it. */
export interface SortKeyField<Value> {
  readonly godot: string;
  readonly first: Value;
  readonly second: Value;
}

/** A row for each field, most significant first. A field with no row does not compile. */
export type SortKeyFields<Key> = { readonly [Field in keyof Key]-?: SortKeyField<Key[Field]> };

/**
 * Proves each field of a sort key read in Godot's place: alone, and against every field below it.
 *
 * @canonical The test table of a port of one of Godot's sort keys
 */
export function describeSortKey<Key extends object>(
  name: string,
  compare: (a: Key, b: Key) => number,
  fields: SortKeyFields<Key>
): void {
  const order = Object.keys(fields) as (keyof Key & string)[];
  const keyOf = (pick: (field: keyof Key & string, at: number) => 'first' | 'second') =>
    Object.fromEntries(order.map((field, at) => [field, fields[field][pick(field, at)]])) as Key;
  const base = keyOf(() => 'first');

  describe(name, () => {
    it.each(order.map((field, at) => ({ field, at, godot: fields[field].godot })))(
      'orders by $field before every field below it ($godot)',
      ({ at }) => {
        const later = keyOf((_, other) => (other === at ? 'second' : 'first'));
        expect(Math.sign(compare(base, later))).toBe(-1);
        expect(Math.sign(compare(later, base))).toBe(1);
        // Each field below asks for the other order.
        const outranking = keyOf((_, other) => (other > at ? 'second' : 'first'));
        expect(Math.sign(compare(outranking, later))).toBe(-1);
      }
    );

    it('leaves two equal keys to the caller', () => {
      expect(compare(base, { ...base })).toBe(0);
    });
  });
}
