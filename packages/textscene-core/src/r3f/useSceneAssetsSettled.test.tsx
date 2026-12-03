import { describe, expect, it, vi } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { viewWrapper } from '../resources/testing/pendingProbe';
import { memoisedImport } from '../resources/memoisedImport';
import { useLazyModule } from '../resources/useLazyModule';
import { useSceneAssetsSettled } from './useSceneAssetsSettled';

function renderInView() {
  const view = viewWrapper();
  return { work: view.work, ...renderHook(() => useSceneAssetsSettled(), { wrapper: view.wrapper }) };
}

/** Lets a work count's notice, which comes a microtask after the change, reach the hook. */
const noticed = () => act(async () => {});

describe('useSceneAssetsSettled', () => {
  it('is settled with no work pending', () => {
    expect(renderInView().result.current).toBe(true);
  });

  it('is pending while a resource loads, and settled once it lands', () => {
    const { work, result } = renderInView();
    let release: () => void = () => {};
    act(() => {
      release = work().resources.begin();
    });
    expect(result.current).toBe(false);
    act(() => release());
    expect(result.current).toBe(true);
  });

  it('is pending while a code import of the view loads, and settled once it lands', async () => {
    const view = viewWrapper();
    let land!: (module: object) => void;
    const load = memoisedImport(() => new Promise<object>((resolve) => (land = resolve)));
    const Reader = () => (useLazyModule(load), null);
    const { result } = renderHook(() => useSceneAssetsSettled(), {
      wrapper: ({ children }) => (
        <view.wrapper>
          <Reader />
          {children}
        </view.wrapper>
      ),
    });
    await noticed();
    expect(result.current).toBe(false);
    await act(async () => land({}));
    await noticed();
    expect(result.current).toBe(true);
  });

  it("stops listening to the view's work once unmounted (edge case)", () => {
    const view = viewWrapper();
    const Settled = () => (useSceneAssetsSettled(), null);
    const tree = (isMounted: boolean) => <view.wrapper>{isMounted && <Settled />}</view.wrapper>;
    const { rerender } = render(tree(false));
    const resources = view.work().resources;
    const subscribe = resources.subscribe.bind(resources);
    const unsubscribes: ReturnType<typeof vi.fn>[] = [];
    vi.spyOn(resources, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = vi.fn(subscribe(listener));
      unsubscribes.push(unsubscribe);
      return unsubscribe;
    });
    rerender(tree(true));
    rerender(tree(false));
    expect(
      unsubscribes.length > 0 && unsubscribes.every((unsubscribe) => unsubscribe.mock.calls.length > 0)
    ).toBe(true);
  });
});
