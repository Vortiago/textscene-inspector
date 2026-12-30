import { expect, it } from 'vitest';
import { DepthResolveProbe } from './depthResolveProbe.js';

const WIDTH = 16;
const STRIDE = WIDTH * 4;

function readback() {
  const values = new Float32Array(STRIDE * 3);
  for (let x = 0; x < WIDTH; x++) {
    const depth = 0.9525 + ((x + 0.5) * 0.02) / WIDTH;
    values[4 * x] = depth;
    values[STRIDE + 4 * x] = depth;
    values[2 * STRIDE + 4 * x] = 1;
  }
  return values;
}

it('accepts two identical sloping rows of resolved depth', () => {
  expect(DepthResolveProbe.matches(readback())).toBe(true);
});

it('refuses a depth difference of one float step in a partial resolve', () => {
  const values = readback();
  values[STRIDE] = values[STRIDE]! + 2 ** -24;
  expect(DepthResolveProbe.matches(values)).toBe(false);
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
  expect(DepthResolveProbe.matches(readback().fill(0.96, 0, 2 * STRIDE))).toBe(false);
  expect(DepthResolveProbe.matches(readback().slice(0, STRIDE))).toBe(false);
});
