import { renderHook, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { useRenderingMethod } from '../hooks/useRenderingMethod';
import { withProject } from '../testing/ProjectFixture';
import { useViewportTarget } from './useViewportTarget';

const targetOf = (size: number) => () => new THREE.WebGLRenderTarget(size, size);

function mountTarget(renderer: string) {
  return renderHook(({ create }) => ({ target: useViewportTarget(create), method: useRenderingMethod() }), {
    initialProps: { create: targetOf(8) },
    wrapper: withProject(`[rendering]\n\nrenderer/rendering_method="${renderer}"\n`),
  });
}

describe('useViewportTarget', () => {
  it('makes a new target when the project sets another renderer, and disposes the old one', async () => {
    const { result } = mountTarget('gl_compatibility');
    const first = result.current.target;
    const dispose = vi.spyOn(first, 'dispose');
    await waitFor(() => expect(result.current.method).toBe('gl_compatibility'));
    expect(result.current.target).not.toBe(first);
    await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  });

  it('makes a new target when `create` changes', () => {
    const { result, rerender } = mountTarget('forward_plus');
    rerender({ create: targetOf(16) });
    expect(result.current.target.width).toBe(16);
  });

  it('keeps its target while neither changes (edge case)', () => {
    const create = targetOf(8);
    const { result, rerender } = mountTarget('forward_plus');
    rerender({ create });
    const { target } = result.current;
    rerender({ create });
    expect(result.current.target).toBe(target);
  });
});
