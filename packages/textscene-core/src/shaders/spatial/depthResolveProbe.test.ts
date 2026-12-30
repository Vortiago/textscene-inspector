import { expect, it } from 'vitest';
import { DepthResolveProbe } from './depthResolveProbe.js';

function readback() {
  const values = new Float32Array(16 * 2 * 4);
  for (let i = 0; i < 32; i++) {
    values[4 * i] = 0.9525 + (((i % 16) + 0.5) * 0.02) / 16;
    values[4 * i + 3] = 1;
  }
  return values;
}

it('accepts two identical sloping rows of resolved depth', () => {
  expect(DepthResolveProbe.matches(readback())).toBe(true);
});

it('refuses a depth difference of one float step in a partial resolve', () => {
  const values = readback();
  values[4 * 23] = values[4 * 23]! + 2 ** -24;
  expect(DepthResolveProbe.matches(values)).toBe(false);
});

it('refuses an empty, flat or incomplete depth readback', () => {
  expect(DepthResolveProbe.matches(new Float32Array())).toBe(false);
  expect(DepthResolveProbe.matches(readback().fill(0.96))).toBe(false);
  expect(DepthResolveProbe.matches(readback().slice(0, 64))).toBe(false);
});
