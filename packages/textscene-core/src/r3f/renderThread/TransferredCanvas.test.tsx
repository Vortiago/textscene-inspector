import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { fakeDisplay } from '../viewShow/fakeDisplay.testkit';
import { TransferredCanvas } from './TransferredCanvas';
import { stubRenderThread } from './stubRenderThread.testkit';
import type { WorkerViewOptions } from './renderThreadMessages';

const OPTIONS: WorkerViewOptions = { hasOnSelect: false };

class StubResizeObserver {
  static instances: StubResizeObserver[] = [];
  constructor(readonly callback: () => void) {
    StubResizeObserver.instances.push(this);
  }
  observe = vi.fn();
  disconnect = vi.fn();
}

afterEach(() => {
  StubResizeObserver.instances = [];
  vi.unstubAllGlobals();
});

function mount(mode: '2D' | '3D' = '3D', options = OPTIONS) {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  const thread = stubRenderThread();
  const view = render(<TransferredCanvas thread={thread} mode={mode} options={options} />);
  return { thread, ...view };
}

describe('TransferredCanvas', () => {
  it('mounts the canvas the worker draws on, in the mode and with the options asked', () => {
    const { thread, container } = mount('2D');

    expect(thread.mountStage).toHaveBeenCalledOnce();
    expect(thread.mountStage).toHaveBeenCalledWith(
      container.querySelector('canvas[data-render-thread]'),
      '2D',
      OPTIONS,
      expect.objectContaining({ devicePixelRatio: expect.any(Number) })
    );
  });

  it('sends the worker the canvas size each time it resizes', () => {
    const { thread } = mount();

    StubResizeObserver.instances[0]!.callback();

    expect(thread.resize).toHaveBeenCalledOnce();
  });

  it('sends the worker the size again when the window’s pixel ratio changes', () => {
    const display = fakeDisplay(1);
    const { thread } = mount();

    act(() => display.moveTo(2));

    expect(thread.resize).toHaveBeenLastCalledWith(expect.objectContaining({ devicePixelRatio: 2 }));
  });

  it('sends the worker new options, and none while they stay the same object', () => {
    const { thread, rerender } = mount();
    const changed = { hasOnSelect: true };

    rerender(<TransferredCanvas thread={thread} mode="3D" options={OPTIONS} />);
    expect(thread.update).not.toHaveBeenCalled();
    rerender(<TransferredCanvas thread={thread} mode="3D" options={changed} />);

    expect(thread.update).toHaveBeenCalledExactlyOnceWith(changed);
  });

  it('answers the requests of the worker on a 3D stage', () => {
    const { thread } = mount('3D');

    expect(thread.onStageRequest).toHaveBeenCalledOnce();
  });

  it('answers no worker request on a 2D stage', () => {
    const { thread } = mount('2D');

    expect(thread.onStageRequest).not.toHaveBeenCalled();
  });

  it('stops watching the canvas size once unmounted', () => {
    const { unmount } = mount();

    unmount();

    expect(StubResizeObserver.instances[0]!.disconnect).toHaveBeenCalledOnce();
  });
});
