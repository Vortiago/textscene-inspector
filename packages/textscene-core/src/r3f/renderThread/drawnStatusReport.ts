import type { GpuFence } from '../tiledUpload/gpuPacer.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';

export interface DrawnStatusReportOptions {
  send(report: WorkerStatusReport): void;
  /** A fence after the commands the context holds now, which passes once the page shows them. */
  fence(): GpuFence;
  /** Runs `task` once the next frame has drawn, and asks for that frame. */
  afterNextFrame(task: () => void): void;
  /** Runs `task` once the frames already asked for have drawn, at once when none are. */
  afterOwedFrames(task: () => void): void;
  /** Runs `task` again a little later, to poll the fence. */
  later(task: () => void): void;
}

/** Holds a settled report until its frame has passed `fence`, which a host sets to the page showing it. */
export function drawnStatusReport({
  send,
  fence,
  afterNextFrame,
  afterOwedFrames,
  later,
}: DrawnStatusReportOptions) {
  let held: WorkerStatusReport | null = null;
  let awaited: GpuFence | null = null;
  let isAwaitingFrame = false;

  /** Sends the held report once `gpu` passes, or fences again for one that came after a command. */
  function sendWhenDrawn(gpu: GpuFence, fenced: WorkerStatusReport): void {
    if (awaited !== gpu) return;
    if (!gpu.isDone()) return later(() => sendWhenDrawn(gpu, fenced));
    awaited = null;
    if (held === null) return;
    // `gpu` covers the same picture then, so new frame numbers on each frame cannot starve the send.
    if (held.commands === fenced.commands && held.isConverging === fenced.isConverging) {
      const drawn = held;
      held = null;
      return send(drawn);
    }
    // Drawn but behind the page: it carries the frame stats, and its count settles nothing there.
    send(fenced);
    // The later commands asked for their own frames: one more of ours would draw an unchanged view.
    awaitFrame(afterOwedFrames);
  }

  function awaitFrame(afterFrame: (task: () => void) => void): void {
    if (awaited || isAwaitingFrame) return;
    isAwaitingFrame = true;
    afterFrame(() => {
      isAwaitingFrame = false;
      if (held === null) return;
      const gpu = (awaited = fence());
      sendWhenDrawn(gpu, held);
    });
  }

  function drop(): void {
    awaited?.dispose();
    awaited = held = null;
  }

  return {
    report(report: WorkerStatusReport): void {
      if (!report.status.settled) {
        drop();
        send(report);
        return;
      }
      held = report;
      awaitFrame(afterNextFrame);
    },
    /** Ends the poll of the fence, whose context the stage's unmount loses, so it would never pass. */
    dispose: drop,
  };
}
