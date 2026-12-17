import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { PageStage2D } from './PageStage2D';
import { stubRenderThread } from './stubRenderThread.testkit';
import { UNFITTED_VIEW } from '../world2D/stageView';

class StubResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
}

afterEach(() => vi.unstubAllGlobals());

function mount() {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  const thread = stubRenderThread();
  const view = render(
    <PageStage2D thread={thread} scenePath="res://a.tscn" options={{ hasOnSelect: false }} />
  );
  return { thread, ...view };
}

describe('PageStage2D', () => {
  it('mounts a 2D canvas for the worker to draw on', () => {
    const { thread } = mount();

    expect(thread.mountStage).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      '2D',
      { hasOnSelect: false },
      expect.anything()
    );
  });

  it('sends the worker the unfitted view once the canvas mounts', () => {
    const { thread } = mount();

    expect(thread.showView2D).toHaveBeenCalledWith(UNFITTED_VIEW);
  });

  it('listens for the views and the viewport size the worker reports', () => {
    const { thread } = mount();

    expect(thread.onDrawnView2D).toHaveBeenCalledOnce();
    expect(thread.onViewportSize2D).toHaveBeenCalledOnce();
  });

  it('redraws the chrome for a viewport size the worker reports', () => {
    const { thread, container } = mount();
    const before = container.innerHTML;

    act(() => thread.onViewportSize2D.mock.calls[0]![0]({ width: 320, height: 200 }));

    expect(container.innerHTML).not.toBe(before);
  });
});
