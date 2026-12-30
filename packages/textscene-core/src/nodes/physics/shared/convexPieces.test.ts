import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { convexPieces } from './convexPieces';

const at = (x: number, y: number) => ({ x, y });

describe('convexPieces', () => {
  it('gives a convex polygon back as one piece', () => {
    const triangle = Float32Array.of(0, 0, 1, 0, 0, 1);
    expect(convexPieces(triangle, 'Refused')).toEqual([[at(0, 0), at(1, 0), at(0, 1)]]);
  });

  it('gives no piece for two points', () => {
    expect(convexPieces(Float32Array.of(0, 0, 1, 0), 'Refused')).toEqual([]);
  });

  it('gives no piece, and warns once, for a polygon that takes too long', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const teeth = Array.from({ length: 4000 }, (_, tooth) => [tooth, 1, tooth + 0.5, 0]).flat();
    const comb = Float32Array.from([...teeth, 4000, 9, 0, 9]);
    expect([convexPieces(comb, 'Refused'), convexPieces(comb, 'Refused')]).toEqual([[], []]);
    expect(warn.mock.calls).toEqual([['Refused: the convex pieces of 8002 points take too long to find']]);
    warn.mockRestore();
  });
});
