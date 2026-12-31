import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import {
  bestFitNormalsTable,
  fillBestFitNormalsTable,
  filledBestFitNormalsTable,
  setBestFitNormalsFill,
} from './bestFitNormalsTable';

const renderer = () => ({ state: {} }) as THREE.WebGLRenderer;

describe('filledBestFitNormalsTable', () => {
  it('fills the one table for a renderer on its first call', () => {
    const fill = vi.fn();

    expect(filledBestFitNormalsTable(renderer(), fill)).toBe(bestFitNormalsTable.texture);
    expect(fill).toHaveBeenCalledWith(bestFitNormalsTable);
  });

  it('keeps the table another path filled for the same renderer', () => {
    const drawn = renderer();
    filledBestFitNormalsTable(drawn, () => {});
    const otherFill = vi.fn();

    filledBestFitNormalsTable(drawn, otherFill);

    expect(otherFill).not.toHaveBeenCalled();
  });

  it('fills the table again for each new renderer (edge case)', () => {
    const fill = vi.fn();

    filledBestFitNormalsTable(renderer(), fill);
    filledBestFitNormalsTable(renderer(), fill);

    expect(fill).toHaveBeenCalledTimes(2);
  });

  it('leaves the renderer unfilled when its fill throws (error case)', () => {
    const failing = renderer();
    expect(() =>
      filledBestFitNormalsTable(failing, () => {
        throw new Error('no context');
      })
    ).toThrow('no context');
    const fill = vi.fn();

    filledBestFitNormalsTable(failing, fill);

    expect(fill).toHaveBeenCalledOnce();
  });
});

describe('fillBestFitNormalsTable', () => {
  it("fills a renderer's table with the registered fill once", () => {
    const fill = vi.fn();
    setBestFitNormalsFill(fill);
    const drawn = renderer();

    fillBestFitNormalsTable(drawn);
    fillBestFitNormalsTable(drawn);

    expect(fill).toHaveBeenCalledExactlyOnceWith(drawn, bestFitNormalsTable);
  });
});
