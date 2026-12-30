/**
 * Packed-array parsers shared by shape/navigation resources. Test data is real
 * Godot navigation syntax: 3D `polygons = [PackedInt32Array(...), ...]` and 2D
 * `polygons = Array[PackedInt32Array]([...])` / `outlines = Array[PackedVector2Array]([...])`.
 */
import { describe, it, expect } from 'vitest';
import {
  parsePackedVector2Array,
  parsePackedVector3Array,
  parsePackedInt32Array,
  parsePackedInt32Arrays,
  parsePackedVector2Arrays,
  parsePackedFloat32Array,
  parseStoredPackedFloat32Array,
  fanTriangulate,
} from './packedArray';
import { LINEAR_SCAN_CEILING_MS, msToRead, unclosedCalls } from '../../godot/testing/unclosedCalls';

describe('parseStoredPackedFloat32Array', () => {
  it('reads finite elements in each spelling', () => {
    expect(parseStoredPackedFloat32Array('PackedFloat32Array(0, 0.5)')).toEqual([0, 0.5]);
    expect(parseStoredPackedFloat32Array('[0, 0.5]')).toEqual([0, 0.5]);
    expect(parseStoredPackedFloat32Array('Array[float]([0, 0.5])')).toEqual([0, 0.5]);
  });

  it('keeps inf and nan elements', () => {
    expect(parseStoredPackedFloat32Array('PackedFloat32Array(nan, inf, -inf)')).toEqual([
      NaN,
      Infinity,
      -Infinity,
    ]);
  });

  it('throws on an element that is no number', () => {
    expect(() => parseStoredPackedFloat32Array('PackedFloat32Array(1, x)')).toThrow();
  });
});

describe('parsePackedFloat32Array', () => {
  it('parses a comma-separated float run', () => {
    expect(parsePackedFloat32Array('PackedFloat32Array(0, 0.642276, 1)')).toEqual([0, 0.642276, 1]);
  });

  it('reads the typed and bare spellings the slot converts', () => {
    // A scalar slot's bare and typed bodies are the same comma-separated numbers the
    // constructor's flat argument list holds.
    expect(parsePackedFloat32Array('Array[float]([0, 0.5, 1])')).toEqual([0, 0.5, 1]);
    expect(parsePackedFloat32Array('[0, 0.5, 1]')).toEqual([0, 0.5, 1]);
    expect(parsePackedFloat32Array('[]')).toEqual([]);
  });

  it('reads an Array[Variant], which Godot leaves untyped (variant_parser.cpp:1371)', () => {
    expect(parsePackedFloat32Array('Array[Variant]([0, 0.5])')).toEqual([0, 0.5]);
    expect([...parsePackedVector2Array('Array[Variant]([Vector2(1, 2)])')]).toEqual([1, 2]);
  });

  it('returns an empty array for an empty literal', () => {
    expect(parsePackedFloat32Array('PackedFloat32Array()')).toEqual([]);
  });

  it('throws on a non-matching wrapper', () => {
    expect(() => parsePackedFloat32Array('PackedInt32Array(1, 2)')).toThrow();
  });

  it('throws when a component is not a number', () => {
    expect(() => parsePackedFloat32Array('PackedFloat32Array(1, x, 3)')).toThrow();
  });

  it('refuses the spellings Godot cannot read, instead of taking a prefix', () => {
    // Godot's tokenizer refuses each of these, which `parseFloat` would accept.
    for (const bad of ['1.2.3', '+1', '.5', '0x10']) {
      expect(() => parsePackedFloat32Array(`PackedFloat32Array(0, ${bad}, 1)`)).toThrow(
        'Invalid number in PackedFloat32Array'
      );
    }
  });

  it('refuses a non-finite element, matching its packed siblings', () => {
    expect(() => parsePackedFloat32Array('PackedFloat32Array(0, inf, 1)')).toThrow(
      'Invalid number in PackedFloat32Array'
    );
  });
});

describe('parsePackedVector3Array', () => {
  it('parses flat x,y,z triples', () => {
    expect(Array.from(parsePackedVector3Array('PackedVector3Array(1, 2, 3, 4, 5, 6)'))).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
});

describe('parsePackedVector2Array', () => {
  it('parses flat x,y pairs', () => {
    const out = parsePackedVector2Array('PackedVector2Array(481.5, 294.25, 459.0, 269.5)');
    expect(Array.from(out)).toEqual([481.5, 294.25, 459.0, 269.5]);
  });

  it('returns empty for an empty array', () => {
    expect(parsePackedVector2Array('PackedVector2Array()')).toHaveLength(0);
  });
});

describe('packed FLOAT element grammar', () => {
  it('refuses a literal Godot cannot read, instead of taking its prefix', () => {
    // `parseFloat` would read `1.2.3` as 1.2, a vertex the file lacks.
    for (const bad of ['1.2.3', '+1', '.5', '0x10']) {
      expect(() => parsePackedVector2Array(`PackedVector2Array(0, 0, ${bad}, 4)`)).toThrow(
        'Invalid number in PackedVector2Array'
      );
    }
  });

  it('throws on a non-finite element rather than substituting a vertex', () => {
    // Legal in the file, undrawable here: the callers' fallback is "draw
    // nothing", and 0 is a vertex the scene never asked for.
    for (const spelling of ['inf', '-inf', 'inf_neg', 'nan']) {
      expect(() => parsePackedVector2Array(`PackedVector2Array(0, 0, ${spelling}, 4)`)).toThrow(
        'Invalid number in PackedVector2Array'
      );
    }
  });
});

describe('parsePackedInt32Array', () => {
  it('parses a comma-separated index run', () => {
    expect(parsePackedInt32Array('PackedInt32Array(0, 1, 2)')).toEqual([0, 1, 2]);
  });

  it('returns an empty array for an empty literal', () => {
    expect(parsePackedInt32Array('PackedInt32Array()')).toEqual([]);
  });

  it('throws on a non-matching wrapper', () => {
    expect(() => parsePackedInt32Array('PackedFloat32Array(0, 1)')).toThrow(/expected a PackedInt32Array/);
  });
});

describe('parsePackedInt32Arrays', () => {
  it('extracts each PackedInt32Array from a bare 3D polygon list', () => {
    const out = parsePackedInt32Arrays('[PackedInt32Array(2, 1, 3), PackedInt32Array(3, 1, 0)]');
    expect(out).toEqual([
      [2, 1, 3],
      [3, 1, 0],
    ]);
  });

  it('reads a crafted value of unclosed calls in linear time (edge case)', () => {
    const value = unclosedCalls('PackedInt32Array(');
    expect(parsePackedInt32Arrays(value)).toEqual([]);
    expect(msToRead(parsePackedInt32Arrays, value)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });

  it('reads an element the way Godot narrows it, not the way parseInt stops', () => {
    // `2e1` is a file Godot loads as 20, where `parseInt` stops at the `e`.
    expect(parsePackedInt32Arrays('[PackedInt32Array(2e1, 1.9, -1.9)]')).toEqual([[20, 1, -1]]);
  });

  it('throws on an element Godot cannot read, like its three float siblings', () => {
    expect(() => parsePackedInt32Arrays('[PackedInt32Array(0, 0x10)]')).toThrow(
      'Invalid number in PackedInt32Array'
    );
  });

  it('extracts the wrapper form whose elements are BARE arrays', () => {
    // `can_convert_strict` lists ARRAY as a source for every PACKED_* type, so
    // a typed array of bare element arrays converts element-wise and loads.
    // The outer `Array[` must not defeat the bare fallback into a silent `[]`.
    expect(parsePackedInt32Arrays('Array[PackedInt32Array]([[0, 1, 2], [0, 2, 3]])')).toEqual([
      [0, 1, 2],
      [0, 2, 3],
    ]);
  });

  it('extracts from the 2D Array[PackedInt32Array]([...]) wrapper form', () => {
    const out = parsePackedInt32Arrays(
      'Array[PackedInt32Array]([PackedInt32Array(0, 1, 2, 3), PackedInt32Array(4, 5, 6, 7, 8)])'
    );
    expect(out).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7, 8],
    ]);
  });

  it('returns no polygons for an empty list', () => {
    expect(parsePackedInt32Arrays('[]')).toEqual([]);
  });
});

describe('fanTriangulate', () => {
  it('passes a triangle through unchanged', () => {
    expect(fanTriangulate([2, 1, 3])).toEqual([2, 1, 3]);
  });

  it('fans a quad into two triangles', () => {
    expect(fanTriangulate([0, 1, 2, 3])).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('fans a pentagon into three triangles', () => {
    expect(fanTriangulate([4, 5, 6, 7, 8])).toEqual([4, 5, 6, 4, 6, 7, 4, 7, 8]);
  });

  it('drops degenerate polygons with fewer than 3 indices', () => {
    expect(fanTriangulate([0, 1])).toEqual([]);
  });
});

describe('parsePackedInt32Arrays — the bare inner-array spelling', () => {
  it('reads sub-polygons written as plain nested arrays', () => {
    // Measured on 4.6.3: `polygons = [[0, 1, 2], [0, 2, 3]]` on a Polygon2D loads
    // as two sub-polygons, and the strict side accepts it (polygon_2d.cpp:720 is
    // an untyped ARRAY and `set_polygons` takes `const Array &`). A `[]` here
    // would fan-triangulate the outline as one polygon, reported by neither layer.
    expect(parsePackedInt32Arrays('[[0, 1, 2], [0, 2, 3]]')).toEqual([
      [0, 1, 2],
      [0, 2, 3],
    ]);
  });

  it('still reads the constructor spellings', () => {
    expect(parsePackedInt32Arrays('[PackedInt32Array(0, 1, 2)]')).toEqual([[0, 1, 2]]);
    expect(parsePackedInt32Arrays('Array[PackedInt32Array]([PackedInt32Array(3, 4, 5)])')).toEqual([
      [3, 4, 5],
    ]);
  });

  it('reads an empty outer array as no sub-polygons', () => {
    expect(parsePackedInt32Arrays('[]')).toEqual([]);
  });

  it('refuses a bare element the tokenizer cannot read', () => {
    expect(() => parsePackedInt32Arrays('[[0, oops, 2]]')).toThrow();
  });
});

describe('parsePackedVector2Arrays', () => {
  it('reads each array of a typed array', () => {
    const value = 'Array[PackedVector2Array]([PackedVector2Array(0, 0, 1, 2), PackedVector2Array(3, 4)])';
    expect(parsePackedVector2Arrays(value).map((flat) => [...flat])).toEqual([
      [0, 0, 1, 2],
      [3, 4],
    ]);
  });

  it('reads an empty array as no arrays', () => {
    expect(parsePackedVector2Arrays('Array[PackedVector2Array]([])')).toEqual([]);
  });
});
