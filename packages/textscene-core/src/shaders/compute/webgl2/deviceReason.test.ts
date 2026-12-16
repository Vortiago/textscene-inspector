import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { deviceReason } from './deviceReason.js';

const rendererWith = (extensions: readonly string[]) =>
  ({ extensions: { has: (name: string) => extensions.includes(name) } }) as unknown as THREE.WebGLRenderer;

describe('deviceReason', () => {
  it('refuses a GPU that draws no float colour, as every stored image is a float target', () => {
    expect(deviceReason(rendererWith([]))).toBe('this GPU draws no float colour (EXT_color_buffer_float)');
  });

  it('gives no reason against a GPU that draws float colour', () => {
    expect(deviceReason(rendererWith(['EXT_color_buffer_float']))).toBeUndefined();
  });
});
