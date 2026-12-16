import type { RootState } from '@react-three/fiber';

/** What the waits read of an R3F root's loop. */
export interface RootLoop {
  frameloop: RootState['frameloop'];
  frames: number;
}

/** Waits on a root's frames. A `never` loop, such as a hidden view's, draws none, so its waits end now. */
export function rootFrameWaits(
  loopOf: () => RootLoop | undefined,
  afterFrame: (task: () => void) => void,
  invalidate: () => void
) {
  const drawsNoFrame = () => loopOf()?.frameloop === 'never';
  return {
    /** Runs `task` once the next frame has drawn, and asks for that frame. */
    afterNextFrame(task: () => void): void {
      if (drawsNoFrame()) return task();
      afterFrame(task);
      invalidate();
    },
    /** Waits only for a frame R3F already owes, as a demand loop draws none unasked. */
    afterOwedFrames(task: () => void): void {
      const loop = loopOf();
      if (loop?.frameloop === 'never' || (loop?.frameloop === 'demand' && loop.frames === 0)) return task();
      afterFrame(task);
    },
  };
}
