import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { bestFitNormalsTable, fillBestFitNormalsTable, setBestFitNormalsFill } from './bestFitNormalsTable';

describe('fillBestFitNormalsTable', () => {
  it('fills the registered table once per renderer and again after a context restore', async () => {
    const { renderer } = await testRenderer();
    const { renderer: other } = await testRenderer();
    const draws: THREE.WebGLRenderer[] = [];
    setBestFitNormalsFill((gl, table) => {
      expect(table).toBe(bestFitNormalsTable);
      draws.push(gl);
    });
    fillBestFitNormalsTable(renderer);
    fillBestFitNormalsTable(other);
    fillBestFitNormalsTable(renderer);
    expect(draws).toEqual([renderer, other]);
    renderer.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    fillBestFitNormalsTable(renderer);
    fillBestFitNormalsTable(other);
    fillBestFitNormalsTable(renderer);
    expect(draws).toEqual([renderer, other, renderer]);
  });

  it('retries a failed fill, then keeps the table', async () => {
    const { renderer } = await testRenderer();
    let attempts = 0;
    setBestFitNormalsFill(() => {
      if (++attempts === 1) throw new Error('no context');
    });
    expect(() => fillBestFitNormalsTable(renderer)).toThrow('no context');
    fillBestFitNormalsTable(renderer);
    fillBestFitNormalsTable(renderer);
    expect(attempts).toBe(2);
  });
});
