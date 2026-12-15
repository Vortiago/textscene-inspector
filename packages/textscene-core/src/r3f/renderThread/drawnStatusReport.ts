import type { GpuFence } from '../tiledUpload/gpuPacer.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';

export interface DrawnStatusReportOptions {
  send(report: WorkerStatusReport): void;
  /** A fence after the commands the context holds now. */
  fence(): GpuFence;
  /** Runs `task` once the next frame has drawn, and asks for that frame. */
  afterNextFrame(task: () => void): void;
  /** Runs `task` again a little later, to poll the fence. */
  later(task: () => void): void;
}

/** Holds a settled report until the GPU ran its frame: only then does a worker's frame reach the page. */
export function drawnStatusReport({ send, fence, afterNextFrame, later }: DrawnStatusReportOptions) {
  let held: WorkerStatusReport | null = null;
  let awaited: GpuFence | null = null;
  let isAwaitingFrame = false;

  /** Sends the held report once `gpu` passes, or fences again for one that came after a command. */
  function sendWhenDrawn(gpu: GpuFence, fenced: WorkerStatusReport): void {
    if (awaited !== gpu) return;
    if (!gpu.isDone()) return later(() => sendWhenDrawn(gpu, fenced));
    awaited = null;
    if (held === null) return;
    // The same commands draw what `gpu` covers, so new frame numbers on each frame cannot starve the send.
    if (held.commands === fenced.commands) {
      const drawn = held;
      held = null;
      return send(drawn);
    }
    // Drawn but behind the page: it carries the frame stats, and its count settles nothing there.
    send(fenced);
    awaitFrame();
  }

  function awaitFrame(): void {
    if (awaited || isAwaitingFrame) return;
    isAwaitingFrame = true;
    afterNextFrame(() => {
      isAwaitingFrame = false;
      if (held === null) return;
      const gpu = (awaited = fence());
      sendWhenDrawn(gpu, held);
    });
  }

  return (report: WorkerStatusReport): void => {
    if (!report.status.settled) {
      awaited?.dispose();
      awaited = held = null;
      send(report);
      return;
    }
    held = report;
    awaitFrame();
  };
}
