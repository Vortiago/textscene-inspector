import { describe, expect, it } from 'vitest';
import { TRANSFORM2D_IDENTITY } from '../math/transform2d';
import {
  snapOrigin,
  snappedCanvasOrigin,
  snappedItemOrigin,
  snappedScreenOffset,
  snappedItemPoint,
  withSnappedOrigin,
} from './pixelSnap';

describe('snappedItemOrigin', () => {
  it.each([
    [0.3, 0],
    [0.5, 1],
    [0.7, 1],
    [-0.3, 0],
    [-0.5, 0],
    [-0.7, -1],
    [-2.5, -2],
    [120, 120],
  ])('takes %s to %s, halves up', (value, snapped) => {
    expect(snappedItemOrigin(value)).toBe(snapped);
  });

  it('adds the half in float, as a real_t origin does', () => {
    expect(snappedItemOrigin(0.49999997)).toBe(1);
  });
});

describe('snappedCanvasOrigin', () => {
  it.each([
    [300.6, 648, 301],
    [10.3, 1152, 10],
    [10.5, 1152, 10],
    [-0.3, 1152, 0],
    [-10.5, 1152, -11],
    [10.3, 1151, 11],
    [10, 1151, 10],
    [-10.5, 1151, -10],
  ])('takes %s in a viewport %s px long to %s', (value, viewportLength, snapped) => {
    expect(snappedCanvasOrigin(value, viewportLength)).toBe(snapped);
  });
});

describe('snappedScreenOffset', () => {
  it.each([
    [0.3, 1152, 0],
    [0.5, 1152, 1],
    [-0.5, 1152, 0],
    [0.7, 1151, 0],
    [-0.3, 1151, -1],
  ])('takes %s in a viewport %s px long to %s', (value, viewportLength, snapped) => {
    expect(snappedScreenOffset(value, viewportLength)).toBe(snapped);
  });
});

describe('snappedItemPoint', () => {
  it('rounds both axes, a half up', () => {
    expect(snappedItemPoint({ x: 10.5, y: -20.5 })).toEqual({ x: 11, y: -20 });
  });

  it('leaves a whole point where it is', () => {
    expect(snappedItemPoint({ x: 7, y: -7 })).toEqual({ x: 7, y: -7 });
  });

  it('rounds a half that only 32-bit floats reach', () => {
    expect(snappedItemPoint({ x: 0.49999999, y: 0.4 })).toEqual({ x: 1, y: 0 });
  });
});

describe('withSnappedOrigin', () => {
  it('rounds both axes of the origin', () => {
    expect(withSnappedOrigin({ ...TRANSFORM2D_IDENTITY, tx: 10.5, ty: -20.5 })).toMatchObject({
      tx: 11,
      ty: -20,
    });
  });

  it('keeps the turn and the scale', () => {
    const turned = { a: 0.6, b: 0.8, c: -0.8, d: 0.6, tx: 0.3, ty: 0.3 };
    expect(withSnappedOrigin(turned)).toEqual({ ...turned, tx: 0, ty: 0 });
  });

  it('leaves a transform on a whole pixel as it is', () => {
    const placed = { ...TRANSFORM2D_IDENTITY, tx: 7, ty: -7 };
    expect(withSnappedOrigin(placed)).toEqual(placed);
  });
});

describe('snapOrigin', () => {
  it.each([
    ['a half', { tx: 10.5, ty: -20.5 }, { tx: 11, ty: -20 }],
    ['a whole pixel', { tx: 7, ty: -7 }, { tx: 7, ty: -7 }],
    ['a fraction under a turn', { a: 0, b: 1, c: -1, d: 0, tx: 0.3 }, { a: 0, b: 1, c: -1, d: 0, tx: 0 }],
  ])('rounds %s in place', (_origin, parts, rounded) => {
    const transform = { ...TRANSFORM2D_IDENTITY, ...parts };
    snapOrigin(transform);
    expect(transform).toEqual({ ...TRANSFORM2D_IDENTITY, ...rounded });
  });
});
