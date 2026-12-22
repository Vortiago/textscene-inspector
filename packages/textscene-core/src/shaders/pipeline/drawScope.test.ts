import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { scopeToDraw } from './drawScope';

/** A renderer whose `render` runs `during`, with two scopes that note each call. */
function scopedRenderer(during: () => void = () => {}) {
  const calls: string[] = [];
  const renderer = { render: () => during() } as unknown as THREE.WebGLRenderer;
  for (const name of ['range', 'mode'])
    scopeToDraw(renderer, {
      leaveDraw: () => void calls.push(`leave ${name}`),
      returnToDraw: () => void calls.push(`return ${name}`),
    });
  return { calls, renderer, render: () => renderer.render(new THREE.Scene(), new THREE.Camera()) };
}

const ONE_RENDER = ['leave range', 'leave mode', 'return mode', 'return range'];

describe('scopeToDraw', () => {
  it('puts each state away before a render, and gives it back in the reverse order', () => {
    const { calls, render } = scopedRenderer();
    render();
    expect(calls).toEqual(ONE_RENDER);
  });

  it('gives each state back after a render that throws (error path)', () => {
    const { calls, render } = scopedRenderer(() => {
      throw new Error('a render that fails');
    });
    expect(render).toThrow('a render that fails');
    expect(calls).toEqual(ONE_RENDER);
  });

  it('puts each state away around a compile too, which keeps its arguments and its answer', () => {
    const calls: unknown[] = [];
    const materials = new Set<THREE.Material>();
    const compile = (...given: unknown[]) => {
      calls.push(given);
      return materials;
    };
    const renderer = { render: () => {}, compile } as unknown as THREE.WebGLRenderer;
    scopeToDraw(renderer, {
      leaveDraw: () => void calls.push('leave'),
      returnToDraw: () => void calls.push('return'),
    });
    const given = [new THREE.Scene(), new THREE.Camera(), new THREE.Scene()] as const;
    expect(renderer.compile(...given)).toBe(materials);
    expect(calls).toEqual(['leave', given, 'return']);
  });

  it('puts a state away once when its scope is given twice', () => {
    const renderer = { render: () => {} } as unknown as THREE.WebGLRenderer;
    let puts = 0;
    const scope = { leaveDraw: () => void puts++, returnToDraw: () => {} };
    scopeToDraw(renderer, scope);
    scopeToDraw(renderer, scope);
    renderer.render(new THREE.Scene(), new THREE.Camera());
    expect(puts).toBe(1);
  });

  it('gives back no scope that a render adds, as that render never put it away (edge case)', () => {
    const added = { leaveDraw: vi.fn(), returnToDraw: vi.fn() };
    const { calls, renderer, render } = scopedRenderer(() => scopeToDraw(renderer, added));
    render();
    expect([calls, added.returnToDraw.mock.calls.length]).toEqual([ONE_RENDER, 0]);
  });

  it('puts the state of a render away for a render inside it (edge case)', () => {
    let isInside = false;
    const { calls, render } = scopedRenderer(() => {
      if (isInside) return;
      isInside = true;
      render();
    });
    render();
    expect(calls).toEqual([...ONE_RENDER.slice(0, 2), ...ONE_RENDER, ...ONE_RENDER.slice(2)]);
  });
});
