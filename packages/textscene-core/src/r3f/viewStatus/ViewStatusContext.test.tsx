import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ViewStatusProvider,
  ViewStatusSourceProvider,
  useViewStatusSource,
  useViewStatusStore,
} from './ViewStatusContext';
import { createViewStatusStore, type ViewStatusSource } from './viewStatus';

const SOURCE: ViewStatusSource = createViewStatusStore();

describe('useViewStatusSource', () => {
  it('is null with no provider', () => {
    expect(renderHook(() => useViewStatusSource()).result.current).toBeNull();
  });

  it('reads the store of the view where no source is given', () => {
    const { result } = renderHook(() => ({ source: useViewStatusSource(), store: useViewStatusStore() }), {
      wrapper: ({ children }: { children: ReactNode }) => <ViewStatusProvider>{children}</ViewStatusProvider>,
    });

    expect(result.current.source).toBe(result.current.store);
  });

  it('reads the source of a render worker’s view, before the store of the page', () => {
    const { result } = renderHook(() => useViewStatusSource(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ViewStatusProvider>
          <ViewStatusSourceProvider source={SOURCE}>{children}</ViewStatusSourceProvider>
        </ViewStatusProvider>
      ),
    });

    expect(result.current).toBe(SOURCE);
  });

  it('reads a source with no store of the page', () => {
    const { result } = renderHook(() => ({ source: useViewStatusSource(), store: useViewStatusStore() }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ViewStatusSourceProvider source={SOURCE}>{children}</ViewStatusSourceProvider>
      ),
    });

    expect(result.current).toEqual({ source: SOURCE, store: null });
  });
});
