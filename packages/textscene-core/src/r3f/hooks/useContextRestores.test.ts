import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { useContextRestores } from './useContextRestores';

it('counts restores of the active canvas and detaches on replacement and unmount', () => {
  const first = new EventTarget();
  const second = new EventTarget();
  const remove = vi.spyOn(second, 'removeEventListener');
  const hook = renderHook(({ target }) => useContextRestores({ domElement: target } as THREE.WebGLRenderer), {
    initialProps: { target: first },
  });
  const restore = (target: EventTarget) =>
    act(() => {
      target.dispatchEvent(new Event('webglcontextrestored'));
    });
  expect(hook.result.current).toBe(0);
  restore(first);
  expect(hook.result.current).toBe(1);
  hook.rerender({ target: second });
  restore(first);
  expect(hook.result.current).toBe(1);
  restore(second);
  expect(hook.result.current).toBe(2);
  hook.unmount();
  expect(remove).toHaveBeenCalledWith('webglcontextrestored', expect.any(Function));
});
