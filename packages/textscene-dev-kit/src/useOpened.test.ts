// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useOpened, type OpenedFromSource } from './useOpened';

function fakeOpened(): OpenedFromSource & { sources: string[]; isDisposed: boolean } {
  const opened = {
    sources: [] as string[],
    isDisposed: false,
    setSource: (source: string) => {
      opened.sources.push(source);
    },
    dispose: () => {
      opened.isDisposed = true;
    },
  };
  return opened;
}

describe('useOpened', () => {
  it('opens once and gives the object each new source', () => {
    const open = vi.fn(fakeOpened);
    const { result, rerender } = renderHook(({ source }) => useOpened(open, source, []), {
      initialProps: { source: 'a' },
    });

    rerender({ source: 'b' });

    expect(open).toHaveBeenCalledTimes(1);
    expect(result.current.sources).toEqual(['a', 'b']);
  });

  it('disposes the object when the component ends', () => {
    const { result, unmount } = renderHook(() => useOpened(fakeOpened, 'a', []));

    unmount();

    expect(result.current.isDisposed).toBe(true);
  });

  it('opens a new object and disposes the old one when a dependency changes (edge case)', () => {
    const { result, rerender } = renderHook(({ key }) => useOpened(fakeOpened, 'a', [key]), {
      initialProps: { key: 1 },
    });
    const first = result.current;

    rerender({ key: 2 });

    expect(result.current).not.toBe(first);
    expect(first.isDisposed).toBe(true);
  });
});
