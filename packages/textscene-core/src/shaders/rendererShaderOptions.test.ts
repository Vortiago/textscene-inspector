import { describe, expect, it } from 'vitest';
import { contextCanvasLights } from './rendererShaderOptions.js';

/** A context whose uniform blocks hold `bytes`. */
const contextOf = (bytes: number) =>
  ({ MAX_UNIFORM_BLOCK_SIZE: 0x8a30, getParameter: () => bytes }) as unknown as WebGL2RenderingContext;

describe('contextCanvasLights', () => {
  it('takes 256 lights on a context whose uniform blocks hold 64 KiB', () => {
    expect(contextCanvasLights(contextOf(65_536))).toBe(256);
  });

  it('takes 64 lights on a context whose uniform blocks hold less', () => {
    expect(contextCanvasLights(contextOf(16_384))).toBe(64);
  });
});
