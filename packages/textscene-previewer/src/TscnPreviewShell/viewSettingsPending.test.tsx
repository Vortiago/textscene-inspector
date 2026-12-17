import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ViewportModeProvider, useViewportMode } from '../ViewportMode/ViewportModeContext';
import type { ViewSettle } from './viewSettle';
import { useViewSettingsPending } from './viewSettingsPending';

const PENDING: ViewSettle = { status: 'pending' };
const settled = (): ViewSettle => ({ status: 'settled' });
const wrapper = ({ children }: { children: ReactNode }) => (
  <ViewportModeProvider>{children}</ViewportModeProvider>
);
const fogHiddenWrapper = ({ children }: { children: ReactNode }) => (
  <ViewportModeProvider initialShow={{ fog: false }}>{children}</ViewportModeProvider>
);

/** The hook beside the toolbar's state, with the view's settle as the test hands it. */
function renderPending(first: ViewSettle, provider = wrapper) {
  return renderHook(
    ({ settle }) => ({ isPending: useViewSettingsPending(settle), mode: useViewportMode() }),
    { wrapper: provider, initialProps: { settle: first } }
  );
}

describe('useViewSettingsPending', () => {
  it('is pending once a Display change leaves the settled view drawing again', () => {
    const { result, rerender } = renderPending(settled());

    act(() => result.current.mode.setShow({ collisions: true }));
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(true);
  });

  it('ends once the view settles with the change', () => {
    const { result, rerender } = renderPending(settled());
    act(() => result.current.mode.setShow({ grid: true }));
    rerender({ settle: PENDING });

    rerender({ settle: settled() });

    expect(result.current.isPending).toBe(false);
  });

  it('is not pending while the first load draws, before any settle', () => {
    const { result } = renderPending(PENDING);

    expect(result.current.isPending).toBe(false);
  });

  it('is not pending for a mode switch, which keeps the Display settings', () => {
    const { result, rerender } = renderPending(settled());

    act(() => result.current.mode.setMode('2D'));
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(false);
  });

  it('stays pending when a Display change is undone before the view settles', () => {
    const { result, rerender } = renderPending(settled());
    act(() => result.current.mode.setShow({ collisions: true }));
    rerender({ settle: PENDING });

    act(() => result.current.mode.setShow({ collisions: false }));

    expect(result.current.isPending).toBe(true);
  });

  it('is pending when a settle arrives in the render that makes the Display change', () => {
    const { result, rerender } = renderPending(settled());

    act(() => {
      result.current.mode.setShow({ collisions: true });
      rerender({ settle: settled() });
    });
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(true);
  });

  it('is not pending for a switch to In-game, whose fog the mode decides', () => {
    const { result, rerender } = renderPending(settled(), fogHiddenWrapper);

    act(() => result.current.mode.setMode('in-game'));
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(false);
  });

  it('is not pending for a Performance flip, which the view does not draw', () => {
    const { result, rerender } = renderPending(settled());

    act(() => result.current.mode.setShow({ performance: true }));
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(false);
  });

  it('is not pending for a mode switch after a Display change the view never drew', () => {
    const { result, rerender } = renderPending(settled());
    act(() => result.current.mode.setShow({ grid: true }));

    act(() => result.current.mode.setMode('2D'));
    rerender({ settle: PENDING });

    expect(result.current.isPending).toBe(false);
  });
});
