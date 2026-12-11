import { describe, expect, it } from 'vitest';
import { jsonValueAsVariant } from './jsonVariant';
import { stringify } from './variantStringify';

describe('jsonValueAsVariant', () => {
  it('reads JSON numbers as floats inside arrays and dictionaries', () => {
    expect(stringify(jsonValueAsVariant({ shape: [7, true, null] }))).toBe(
      '{ "shape": [7.0, true, <null>] }'
    );
  });

  it('refuses JSON beyond the Godot depth limit', () => {
    let value: unknown = 1;
    for (let depth = 0; depth < 1026; depth++) value = [value];

    expect(() => jsonValueAsVariant(value)).toThrow('JSON structure is too deep');
  });
});
