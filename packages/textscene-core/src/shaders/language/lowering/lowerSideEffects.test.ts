import { describe, expect, it } from 'vitest';
import { treeOf } from '../parsedTree.testkit.js';
import { FreshNames } from './freshNames.js';
import { loweredText, text } from './lowering.testkit.js';
import { lowerSideEffects } from './lowerSideEffects.js';
import { block, flow, operator, variable } from './nodes.js';

const lowered = (source: string) => loweredText(lowerSideEffects, source);

describe('lowerSideEffects', () => {
  it('checks a shared expression once in each lowering, including a second pass over the same tree', () => {
    const f = treeOf('float f(float a) { return a + a + (a + a); }').functions[0]!;
    const a = variable('a', 'float', f.position);
    const sum = operator('OP_ADD', [a, a], f.position);
    let reads = 0;
    const shared = {
      ...sum,
      get operands() {
        reads++;
        return sum.operands;
      },
    };
    const value = operator('OP_ADD', [shared, shared], f.position);
    const body = block([flow('FLOW_OP_RETURN', [value], [], f.position)], f.position);
    for (let pass = 1; pass <= 2; pass++) {
      lowerSideEffects({ ...f, body }, new FreshNames(f));
      expect(reads).toBe(pass);
    }
  });

  it('keeps a value read before a part that writes it', () => {
    expect(lowered('float f(float a) { return a + (a = 3.0); }')).toBe(
      text('float f(float a) {', ['float lowered_value_1 = a;', 'return (lowered_value_1 + (a = 3.0));'], '}')
    );
  });

  it.each(['sampler2D', 'samplerExternalOES'])(
    'keeps %s bound when the coordinates come from an inout call',
    (type) => {
      const signature = `vec4 f(${type} ramp, float seed) {`;
      expect(
        lowered(
          'float next_uv(inout float seed) { seed += 0.25; return seed; } ' +
            signature +
            ' return texture(ramp, vec2(next_uv(seed))); }'
        )
      ).toBe(text(signature, ['return texture(ramp, vec2(next_uv(seed)));'], '}'));
    }
  );

  it('saves the sampler index before the coordinates change it', () => {
    expect(lowered('vec4 f(sampler2D ramps[2], int i) { return texture(ramps[i], vec2(float(i++))); }')).toBe(
      text(
        'vec4 f(sampler2D ramps[2], int i) {',
        ['int lowered_value_1 = i;', 'return texture(ramps[lowered_value_1], vec2(float(i++)));'],
        '}'
      )
    );
  });

  it('evaluates a sampler index that writes exactly once, before a later write', () => {
    const signature = 'vec4 f(sampler2D ramps[2], int i, float u) {';
    expect(lowered(signature + ' return texture(ramps[i++], vec2(u++)); }')).toBe(
      text(
        signature,
        ['int lowered_value_1 = i++;', 'return texture(ramps[lowered_value_1], vec2(u++));'],
        '}'
      )
    );
  });

  it.each(['Data', 'image2D', 'texture2D', 'samplerSettings'])(
    'copies a %s input after a later write unless the parameter is const',
    (type) => {
      const source = (qualifier: string) =>
        [
          `struct ${type} { float x; };`,
          `float read_val(${qualifier}${type} a, float ignored) { return a.x; }`,
          `float change(inout ${type} a) { a.x = 2.0; return a.x; }`,
          `float probe(${type} a) { return read_val(a, change(a)); }`,
        ].join('\n');
      expect(lowered(source(''))).toContain('return read_val(a, change(a));');
      expect(lowered(source('const '))).toContain(
        `${type} lowered_value_1 = a;\n\treturn read_val(lowered_value_1, change(a));`
      );
    }
  );

  it('keeps an input index and a computed value before a later write', () => {
    const signature = 'float f(float a[2], int i) {';
    expect(
      lowered(
        'float read_val(float a, float b, int c) { return a + b; } ' +
          signature +
          ' return read_val(a[i], a[i] + 1.0, i++); }'
      )
    ).toBe(
      text(
        signature,
        [
          'int lowered_value_1 = i;',
          'float lowered_value_2 = (a[i] + 1.0);',
          'return read_val(a[lowered_value_1], lowered_value_2, i++);',
        ],
        '}'
      )
    );
  });

  it('saves a stepped input index once while the next argument changes its element', () => {
    const signature = 'float f(float a[2], int i) {';
    expect(
      lowered(
        'float read_val(float x, float ignored) { return x; } ' +
          'float change(inout float x) { x = 2.0; return x; } ' +
          signature +
          ' return read_val(a[i++], change(a[0])); }'
      )
    ).toBe(
      text(
        signature,
        ['int lowered_value_1 = i++;', 'return read_val(a[lowered_value_1], change(a[0]));'],
        '}'
      )
    );
  });

  it('runs one side of a select that writes, in an if', () => {
    expect(lowered('int f(int a, bool c) { return c ? a++ : a--; }')).toBe(
      text(
        'int f(int a, bool c) {',
        [
          'int lowered_value_1;',
          'if (c) (lowered_value_1 = a++);',
          'else (lowered_value_1 = a--);',
          'return lowered_value_1;',
        ],
        '}'
      )
    );
  });

  it('runs the second side of && only when the first is true', () => {
    expect(lowered('bool f(int a) { return a > 0 && a++ > 1; }')).toBe(
      text(
        'bool f(int a) {',
        [
          'bool lowered_value_1 = (a > 0);',
          'if (lowered_value_1) (lowered_value_1 = (a++ > 1));',
          'return lowered_value_1;',
        ],
        '}'
      )
    );
  });

  it('runs the second side of || only when the first is false', () => {
    expect(lowered('bool f(int a) { return a > 0 || a++ > 1; }')).toBe(
      text(
        'bool f(int a) {',
        [
          'bool lowered_value_1 = (a > 0);',
          'if (!(lowered_value_1)) (lowered_value_1 = (a++ > 1));',
          'return lowered_value_1;',
        ],
        '}'
      )
    );
  });

  it('runs an index that writes once, before a compound assignment', () => {
    expect(
      lowered('float f(int i) { float a[3] = float[3](1.0, 2.0, 3.0); a[i++] += 1.0; return a[0]; }')
    ).toBe(
      text(
        'float f(int i) {',
        [
          'float a[3] = {1.0, 2.0, 3.0};',
          'int lowered_value_1 = i++;',
          '(a[lowered_value_1] += 1.0);',
          'return a[0];',
        ],
        '}'
      )
    );
  });

  it('keeps an index that reads before a value that writes, as GLSL reads the place first', () => {
    expect(lowered('int f(int i) { int a[3] = int[3](0, 0, 0); a[i] = 10 + i++; return a[0]; }')).toBe(
      text(
        'int f(int i) {',
        [
          'int a[3] = {0, 0, 0};',
          'int lowered_value_1 = i;',
          '(a[lowered_value_1] = (10 + i++));',
          'return a[0];',
        ],
        '}'
      )
    );
  });

  it('splits a declaration, so a value that writes runs after the names before it', () => {
    expect(lowered('int f(int a) { int b = 1, c = b + a++; return c; }')).toBe(
      text(
        'int f(int a) {',
        ['int b = 1;', 'int lowered_value_1 = b;', 'int c = (lowered_value_1 + a++);', 'return c;'],
        '}'
      )
    );
  });

  it('orders the writes of a condition before its if', () => {
    expect(lowered('int f(int a, bool c) { int b = 0; if (c && a++ > 0) { b = 1; } return b; }')).toBe(
      text(
        'int f(int a, bool c) {',
        [
          'int b = 0;',
          'bool lowered_value_1 = c;',
          'if (lowered_value_1) (lowered_value_1 = (a++ > 0));',
          'if (lowered_value_1) {',
          ['(b = 1);'],
          '}',
          'return b;',
        ],
        '}'
      )
    );
  });

  it('passes an inout place before an argument that writes it, as glslang reads it after the arguments', () => {
    expect(
      lowered('void s(inout float x, float y) { x += y; } float f(float b) { s(b, b = 2.0); return b; }')
    ).toBe(text('float f(float b) {', ['s(b, (b = 2.0));', 'return b;'], '}'));
  });

  it('keeps the indices of each place a call writes, when it writes more than one', () => {
    expect(
      lowered(
        'void s(out int i, out float x) { i = 1; x = 2.0; } float f(float a) { float v[2]; int k = 0; s(k, v[k]); return v[0]; }'
      )
    ).toBe(
      text(
        'float f(float a) {',
        [
          'float v[2];',
          'int k = 0;',
          'int lowered_value_1 = k;',
          's(k, v[lowered_value_1]);',
          'return v[0];',
        ],
        '}'
      )
    );
  });

  it('leaves a statement whose write nothing reads around', () => {
    expect(lowered('int f(int a) { a++; return a; }')).toBe(
      text('int f(int a) {', ['a++;', 'return a;'], '}')
    );
  });
  it('copies the array a select over arrays gives, in an if', () => {
    expect(lowered('float f(bool c, float a[2], float b[2]) { return (c ? a : b)[1]; }')).toBe(
      text(
        'float f(bool c, float a[2], float b[2]) {',
        [
          'float lowered_value_1[2];',
          'if (c) lowered_value_1 = a;',
          'else lowered_value_1 = b;',
          'return lowered_value_1[1];',
        ],
        '}'
      )
    );
  });

  it('runs a write before a later select over arrays that reads the written array', () => {
    expect(lowered('float f(bool c, float a[2], float b[2]) { return (a[0] = 7.0) + (c ? a : b)[0]; }')).toBe(
      text(
        'float f(bool c, float a[2], float b[2]) {',
        [
          'float lowered_value_1 = (a[0] = 7.0);',
          'float lowered_value_2[2];',
          'if (c) lowered_value_2 = a;',
          'else lowered_value_2 = b;',
          'return (lowered_value_1 + lowered_value_2[0]);',
        ],
        '}'
      )
    );
  });

  it('selects between arrays on the second side of && only when the first is true', () => {
    expect(lowered('bool f(bool c, float a[2], float b[2]) { return c && (c ? a : b)[1] > 0.5; }')).toBe(
      text(
        'bool f(bool c, float a[2], float b[2]) {',
        [
          'bool lowered_value_1 = c;',
          'if (lowered_value_1) {',
          [
            'float lowered_value_2[2];',
            'if (c) lowered_value_2 = a;',
            'else lowered_value_2 = b;',
            '(lowered_value_1 = (lowered_value_2[1] > 5.0e-1));',
          ],
          '}',
          'return lowered_value_1;',
        ],
        '}'
      )
    );
  });

  it('selects between arrays in the index of an assigned place, before the value', () => {
    expect(
      lowered('float f(bool c, int ia[2], int ib[2]) { float v[2]; v[(c ? ia : ib)[0]] = 3.0; return v[0]; }')
    ).toBe(
      text(
        'float f(bool c, int ia[2], int ib[2]) {',
        [
          'float v[2];',
          'int lowered_value_1[2];',
          'if (c) lowered_value_1 = ia;',
          'else lowered_value_1 = ib;',
          'int lowered_value_2 = lowered_value_1[0];',
          '(v[lowered_value_2] = 3.0);',
          'return v[0];',
        ],
        '}'
      )
    );
  });
});
