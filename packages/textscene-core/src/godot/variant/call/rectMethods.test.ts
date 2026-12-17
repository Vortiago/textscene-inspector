import { describe, expect, it } from 'vitest';
import { bool, variant, vector2 } from '../value/variant.js';
import { RECT2_METHODS, RECT2I_METHODS } from './rectMethods.js';
import type { MethodContext } from './methodPort.js';

/** The math methods read no random generator and call no Callable. */
const NO_CONTEXT = {} as MethodContext;

const rect2 = (x: number, y: number, w: number, h: number) => variant('RECT2', { x, y, w, h });
const rect2i = (x: number, y: number, w: number, h: number) => variant('RECT2I', { x, y, w, h });
const vector2i = (x: number, y: number) => variant('VECTOR2I', { x, y });

describe('RECT2_METHODS', () => {
  it('merges two rects into the smallest rect that holds both', () => {
    expect(RECT2_METHODS.merge!.run(rect2(0, 0, 1, 1), [rect2(2, 3, 1, 1)], NO_CONTEXT)).toEqual(
      rect2(0, 0, 3, 4)
    );
  });

  it('gives the empty rect for two rects that do not meet', () => {
    expect(RECT2_METHODS.intersection!.run(rect2(0, 0, 1, 1), [rect2(2, 2, 1, 1)], NO_CONTEXT)).toEqual(
      rect2(0, 0, 0, 0)
    );
  });

  it('makes a negative size positive in abs', () => {
    expect(RECT2_METHODS.abs!.run(rect2(1, 2, -3, -4), [], NO_CONTEXT)).toEqual(rect2(-2, -2, 3, 4));
  });

  it('holds a point on the near edge in has_point', () => {
    expect(RECT2_METHODS.has_point!.run(rect2(1, 0, 2, 1), [vector2({ x: 1, y: 0 })], NO_CONTEXT)).toEqual(
      bool(true)
    );
  });

  it('refuses a point at the float32 end that a tiny width rounds onto in has_point', () => {
    const rect = rect2(1, 0, Math.fround(1e-8), 1);
    expect(RECT2_METHODS.has_point!.run(rect, [vector2({ x: 1, y: 0.5 })], NO_CONTEXT)).toEqual(bool(false));
  });
});

describe('RECT2I_METHODS', () => {
  it('wraps the int32 end of a rect that grows past the range', () => {
    expect(RECT2I_METHODS.grow!.run(rect2i(2147483647, 0, 0, 0), [1], NO_CONTEXT)).toEqual(
      rect2i(2147483646, -1, 2, 2)
    );
  });

  it('refuses a point past the int32 end that wraps in has_point', () => {
    const rect = rect2i(2147483600, 0, 100, 10);
    expect(RECT2I_METHODS.has_point!.run(rect, [vector2i(2147483640, 5)], NO_CONTEXT)).toEqual(bool(false));
  });

  it('declares int32 parameters for the scalar forms', () => {
    expect(RECT2I_METHODS.grow!.parameters).toEqual(['int32_t']);
  });
});
