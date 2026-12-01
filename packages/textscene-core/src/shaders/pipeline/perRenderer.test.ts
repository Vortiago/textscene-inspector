import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { perRenderer } from './perRenderer.js';

const newRenderer = () => ({}) as THREE.WebGLRenderer;

describe('perRenderer', () => {
  it('builds once for each renderer', () => {
    const build = vi.fn(() => ({}));
    const valueOf = perRenderer(build);
    const first = newRenderer();
    const second = newRenderer();

    expect(valueOf(first)).toBe(valueOf(first));
    expect(valueOf(second)).not.toBe(valueOf(first));
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('stores nothing for a build that throws, so the next call builds again', () => {
    const build = vi
      .fn<() => string>()
      .mockImplementationOnce(() => {
        throw new Error('build failed');
      })
      .mockReturnValue('built');
    const valueOf = perRenderer(build);
    const renderer = newRenderer();

    expect(() => valueOf(renderer)).toThrow('build failed');
    expect(valueOf(renderer)).toBe('built');
    expect(build).toHaveBeenCalledTimes(2);
  });
});
