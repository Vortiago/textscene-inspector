import * as THREE from 'three';
import { expect, it, onTestFinished } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { DepthResolveProbe } from './depthResolveProbe.js';

const WIDTH = 16;
const STRIDE = WIDTH * 4;
const FIRST = 3;
const LAST = 11;

function readback(depthAt = (x: number) => 0.9525 + ((x + 0.5) * 0.02) / WIDTH) {
  const values = new Float32Array(STRIDE * 3);
  for (let x = 0; x < WIDTH; x++) {
    const depth = depthAt(x);
    values[4 * x] = depth;
    values[STRIDE + 4 * x] = x >= FIRST && x <= LAST ? depth : 1;
    values[2 * STRIDE + 4 * x] = 1;
  }
  return values;
}

it('accepts an offset partial resolve that matches the same columns of the full slope', () => {
  expect(DepthResolveProbe.matches(readback())).toBe(true);
});

it.each([FIRST, FIRST + 1, LAST])(
  'refuses a depth difference of one float step in column %i of a partial resolve',
  (x) => {
    const values = readback();
    const offset = STRIDE + 4 * x;
    values[offset] = values[offset]! + 2 ** -24;
    expect(DepthResolveProbe.matches(values)).toBe(false);
  }
);

it('refuses a full-width resolve or a write past either side of the rectangle', () => {
  const full = readback();
  full.copyWithin(STRIDE, 0, STRIDE);
  expect(DepthResolveProbe.matches(full)).toBe(false);
  for (const x of [FIRST - 1, LAST + 1]) {
    const values = readback();
    values[STRIDE + 4 * x] = values[4 * x]!;
    expect(DepthResolveProbe.matches(values)).toBe(false);
  }
});

it('refuses a partial resolve that leaves its row clear or writes the adjacent row', () => {
  const skipped = readback();
  skipped.copyWithin(STRIDE, 2 * STRIDE);
  expect(DepthResolveProbe.matches(skipped)).toBe(false);
  const overwritten = readback();
  overwritten.copyWithin(2 * STRIDE, 0, STRIDE);
  expect(DepthResolveProbe.matches(overwritten)).toBe(false);
});

it('refuses an empty, flat or incomplete depth readback', () => {
  expect(DepthResolveProbe.matches(new Float32Array())).toBe(false);
  expect(DepthResolveProbe.matches(readback(() => 0.96))).toBe(false);
  expect(DepthResolveProbe.matches(readback().slice(0, STRIDE))).toBe(false);
});

it.each([false, true])(
  'allows partial float copies only with one sample (stencil=%s)',
  async (stencilBuffer) => {
    const { renderer } = await testRenderer();
    const probe = new DepthResolveProbe();
    for (const samples of [0, 4]) {
      const depthTexture = new THREE.DepthTexture(32, 16, THREE.FloatType);
      if (stencilBuffer) depthTexture.format = THREE.DepthStencilFormat;
      const target = new THREE.WebGLRenderTarget(32, 16, { depthTexture, stencilBuffer, samples });
      onTestFinished(() => target.dispose());
      renderer.setRenderTarget(target);
      expect(probe.allows(renderer)).toBe(samples === 0);
      renderer.setViewport(2, 0, 16, 8);
      expect(probe.allows(renderer)).toBe(false);
      renderer.setRenderTarget(null);
    }
  }
);
