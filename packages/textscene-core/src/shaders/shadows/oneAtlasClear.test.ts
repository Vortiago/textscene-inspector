import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { OneAtlasClear } from './oneAtlasClear';

const atlas = new THREE.WebGLRenderTarget(8, 8);
const isAtlas = (target: THREE.WebGLRenderTarget | null) => target === atlas;

/** A renderer that lists each clear's target and scissor test, as three binds then clears each map. */
function clearingRenderer() {
  let bound: THREE.WebGLRenderTarget | null = null;
  let isScissored = false;
  const masks = { colour: true, depth: true };
  const cleared: [THREE.WebGLRenderTarget | null, boolean][] = [];
  const scissor = new THREE.Vector4();
  const rectangles: number[][] = [];
  const outputs: number[][] = [];
  const maskedAtClear: (typeof masks)[] = [];
  const renderer = {
    getContext: () => ({ drawBuffers: (slots: number[]) => outputs.push([...slots]) }),
    getRenderTarget: () => bound,
    clear: vi.fn(() => {
      cleared.push([bound, isScissored]);
      if (isScissored) rectangles.push(scissor.toArray());
      maskedAtClear.push({ ...masks });
    }),
    state: {
      scissor: (rect: THREE.Vector4) => scissor.copy(rect),
      drawBuffers: (target: THREE.WebGLRenderTarget) =>
        outputs.push(target.textures.map((_, i) => 0x8ce0 + i)),
      setScissorTest: (on: boolean) => (isScissored = on),
      buffers: {
        color: { setMask: (on: boolean) => (masks.colour = on) },
        depth: { setMask: (on: boolean) => (masks.depth = on) },
      },
    },
  } as unknown as THREE.WebGLRenderer;
  const bindAndClear = (target: THREE.WebGLRenderTarget) => {
    bound = target;
    isScissored = target.scissorTest;
    scissor.copy(target.scissor);
    renderer.clear();
  };
  return {
    renderer,
    cleared,
    bindAndClear,
    isScissored: () => isScissored,
    masks,
    maskedAtClear,
    rectangles,
    outputs,
  };
}

describe('OneAtlasClear', () => {
  it('routes only the atlas to NONE and releases the hook at the end of the pass', () => {
    const { renderer, outputs } = clearingRenderer();
    const other = new THREE.WebGLRenderTarget(8, 8, { count: 2 });
    const pass = new OneAtlasClear(renderer, isAtlas);
    const framebuffer = {};
    const original = renderer.state.drawBuffers;
    pass.start(true, false);
    try {
      renderer.state.drawBuffers(atlas, framebuffer);
      expect(outputs.at(-1)).toEqual([0]);
      renderer.state.drawBuffers(other, framebuffer);
      expect(outputs.at(-1)).toEqual([0x8ce0, 0x8ce1]);
    } finally {
      pass.end();
    }
    expect(renderer.state.drawBuffers).toBe(original);
    renderer.state.drawBuffers(atlas, framebuffer);
    expect(outputs.at(-1)).toEqual([0x8ce0]);
  });

  it.each([
    { step: [1, 0] as const, next: [8, 0, 4, 4] },
    { step: [-1, 1] as const, next: [0, 4, 4, 4] },
  ])(
    'refills both raw borders without touching other slots or clearing their depth ($step)',
    ({ step, next }) => {
      const { renderer, bindAndClear, rectangles } = clearingRenderer();
      const target = new THREE.WebGLRenderTarget(16, 16);
      target.scissorTest = true;
      target.scissor.set(5, 1, 2, 2);
      const pass = new OneAtlasClear(renderer, (t) => t === target);
      const clear = vi.mocked(renderer.clear);
      pass.start(false, true, [{ x: 4, y: 0, size: 4, paraboloidStep: step }]);
      bindAndClear(target);
      target.scissor.set(5 + step[0] * 2, 1 + step[1] * 2, 2, 2);
      bindAndClear(target);
      pass.end();
      expect(rectangles).toEqual([[4, 0, 4, 4], next, [5, 1, 2, 2], target.scissor.toArray()]);
      expect(clear).toHaveBeenNthCalledWith(1, true, false, false);
      expect(clear).toHaveBeenNthCalledWith(2, true, false, false);
    }
  );

  it('clears depth alone without enabling colour on a depth-only pass', () => {
    const { renderer, bindAndClear, maskedAtClear, masks } = clearingRenderer();
    const clear = renderer.clear;
    const pass = new OneAtlasClear(renderer, isAtlas);
    pass.start(true, false);
    bindAndClear(atlas);
    pass.end();
    expect(clear).toHaveBeenCalledWith(false, undefined, undefined);
    expect(maskedAtClear).toEqual([{ colour: false, depth: true }]);
    expect(masks.colour).toBe(true);
    pass.start();
    bindAndClear(atlas);
    pass.end();
    expect(maskedAtClear[1]).toEqual({ colour: true, depth: true });
  });

  it('clears the atlas at its first clear in a pass and keeps it for each later light', () => {
    const { renderer, cleared, bindAndClear } = clearingRenderer();
    const clears = new OneAtlasClear(renderer, isAtlas);
    clears.start();
    bindAndClear(atlas);
    bindAndClear(atlas);
    bindAndClear(atlas);
    clears.end();
    expect(cleared.map(([target]) => target)).toEqual([atlas]);
  });

  it('clears the whole atlas, past a slot’s scissor, and gives the draws the scissor back', () => {
    const { renderer, cleared, bindAndClear, isScissored } = clearingRenderer();
    const slotted = new THREE.WebGLRenderTarget(8, 8);
    slotted.scissorTest = true;
    new OneAtlasClear(renderer, (target) => target === slotted).start();
    bindAndClear(slotted);
    expect(cleared).toEqual([[slotted, false]]);
    expect(isScissored()).toBe(true);
  });

  it('clears the colour and depth of the atlas though the last draw wrote neither', () => {
    const { renderer, bindAndClear, masks, maskedAtClear } = clearingRenderer();
    new OneAtlasClear(renderer, isAtlas).start();
    masks.colour = false;
    masks.depth = false;
    bindAndClear(atlas);
    expect(maskedAtClear).toEqual([{ colour: true, depth: true }]);
  });

  it('clears every other target as three asks, scissored as bound', () => {
    const { renderer, cleared, bindAndClear } = clearingRenderer();
    const other = new THREE.WebGLRenderTarget(8, 8);
    other.scissorTest = true;
    new OneAtlasClear(renderer, isAtlas).start();
    bindAndClear(other);
    bindAndClear(atlas);
    bindAndClear(other);
    expect(cleared).toEqual([
      [other, true],
      [atlas, false],
      [other, true],
    ]);
  });

  it('clears the atlas again in the next pass', () => {
    const { renderer, cleared, bindAndClear } = clearingRenderer();
    const clears = new OneAtlasClear(renderer, isAtlas);
    for (let pass = 0; pass < 2; pass++) {
      clears.start();
      bindAndClear(atlas);
      clears.end();
    }
    expect(cleared).toHaveLength(2);
  });

  it('gives the renderer its clear back at the end of the pass', () => {
    const { renderer } = clearingRenderer();
    const own = renderer.clear;
    const clears = new OneAtlasClear(renderer, isAtlas);
    clears.start();
    clears.end();
    expect(renderer.clear).toBe(own);
  });

  it('leaves the renderer’s clear alone when it ends without a start (error case)', () => {
    const { renderer } = clearingRenderer();
    const own = renderer.clear;
    new OneAtlasClear(renderer, isAtlas).end();
    expect(renderer.clear).toBe(own);
  });

  it('skips a later clear before a clear hook installed since the last pass sees it (edge case)', () => {
    const { renderer, bindAndClear } = clearingRenderer();
    const clears = new OneAtlasClear(renderer, isAtlas);
    const own = renderer.clear;
    const hooked = vi.fn((...args: Parameters<typeof own>) => own.call(renderer, ...args));
    renderer.clear = hooked;
    clears.start();
    bindAndClear(atlas);
    bindAndClear(atlas);
    clears.end();
    expect(hooked).toHaveBeenCalledOnce();
    expect(renderer.clear).toBe(hooked);
  });

  it('keeps the arguments of a clear it lets through (edge case)', () => {
    const { renderer } = clearingRenderer();
    const own = renderer.clear;
    new OneAtlasClear(renderer, isAtlas).start();
    renderer.clear(true, false, false);
    expect(own).toHaveBeenCalledWith(true, false, false);
  });
});
