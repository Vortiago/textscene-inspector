import { describe, expect, it, vi } from 'vitest';
import { rootFrameWaits, type RootLoop } from './rootFrameWaits';

function waits(loop: RootLoop | undefined) {
  const afterFrame = vi.fn();
  const invalidate = vi.fn();
  return { ...rootFrameWaits(() => loop, afterFrame, invalidate), afterFrame, invalidate };
}

describe('rootFrameWaits', () => {
  it('asks for the next frame and runs the task after it', () => {
    const { afterNextFrame, afterFrame, invalidate } = waits({ frameloop: 'demand', frames: 0 });
    const task = vi.fn();
    afterNextFrame(task);
    expect(afterFrame).toHaveBeenCalledWith(task);
    expect(invalidate).toHaveBeenCalledOnce();
    expect(task).not.toHaveBeenCalled();
  });

  it('runs the task at once on a root that draws no frame, such as a hidden one', () => {
    const { afterNextFrame, afterOwedFrames, invalidate } = waits({ frameloop: 'never', frames: 0 });
    const next = vi.fn();
    const owed = vi.fn();
    afterNextFrame(next);
    afterOwedFrames(owed);
    expect(next).toHaveBeenCalledOnce();
    expect(owed).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('runs the task at once when a demand loop owes no frame', () => {
    const { afterOwedFrames, afterFrame } = waits({ frameloop: 'demand', frames: 0 });
    const task = vi.fn();
    afterOwedFrames(task);
    expect(task).toHaveBeenCalledOnce();
    expect(afterFrame).not.toHaveBeenCalled();
  });

  it('waits for an owed frame', () => {
    const { afterOwedFrames, afterFrame } = waits({ frameloop: 'demand', frames: 1 });
    const task = vi.fn();
    afterOwedFrames(task);
    expect(afterFrame).toHaveBeenCalledWith(task);
    expect(task).not.toHaveBeenCalled();
  });

  it('waits for a frame from a root not yet made', () => {
    const { afterOwedFrames, afterFrame } = waits(undefined);
    const task = vi.fn();
    afterOwedFrames(task);
    expect(afterFrame).toHaveBeenCalledWith(task);
  });
});
