import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { clearToZero } from './clearToZero.js';

/** A renderer after the opaque sentinel's draw, which writes neither colour nor depth. */
function rendererAfterSentinelDraw() {
  const masks = { colour: false, depth: false };
  const clears: (typeof masks)[] = [];
  const renderer = {
    getClearColor: (target: THREE.Color) => target.set(0x336699),
    getClearAlpha: () => 1,
    setClearColor: vi.fn(),
    state: {
      buffers: {
        color: { setMask: (mask: boolean) => (masks.colour = mask) },
        depth: { setMask: (mask: boolean) => (masks.depth = mask) },
      },
    },
    clear: () => clears.push({ ...masks }),
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, clears };
}

describe('a clear to zero', () => {
  it('turns colour and depth writes on, as the clear obeys the write masks the last draw left', () => {
    const { renderer, clears } = rendererAfterSentinelDraw();

    clearToZero(renderer);

    expect(clears).toEqual([{ colour: true, depth: true }]);
  });
});
