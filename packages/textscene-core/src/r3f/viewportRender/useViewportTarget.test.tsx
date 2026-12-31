import { renderHook, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { withSettledProject } from '../testing/ProjectFixture';
import { useViewportTarget } from './useViewportTarget';

const targetOf = (size: number) => () => new THREE.WebGLRenderTarget(size, size);

function mountTarget(renderer: string) {
  const { ProjectFixture, untilSettled } = withSettledProject(
    `[rendering]\n\nrenderer/rendering_method="${renderer}"\n`
  );
  const mounted = renderHook(({ create }) => useViewportTarget(create), {
    initialProps: { create: targetOf(8) },
    wrapper: ProjectFixture,
  });
  return { ...mounted, untilSettled };
}

describe('useViewportTarget', () => {
  it('makes a new target when the project sets another renderer, and disposes the old one', async () => {
    const { result, untilSettled } = mountTarget('gl_compatibility');
    const first = result.current;
    const dispose = vi.spyOn(first, 'dispose');
    await untilSettled();
    expect(result.current).not.toBe(first);
    await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  });

  it('makes a new target when `create` changes', () => {
    const { result, rerender } = mountTarget('forward_plus');
    rerender({ create: targetOf(16) });
    expect(result.current.width).toBe(16);
  });

  it('keeps its target when settings of the same renderer land (edge case)', async () => {
    const { result, untilSettled } = mountTarget('forward_plus');
    const first = result.current;
    await untilSettled();
    expect(result.current).toBe(first);
  });
});
