/**
 * Mounted once inside each `<Canvas>`: it owns the canvas's tiled upload queue,
 * provides it to the consumers below, and advances it every frame at the pace the
 * GPU keeps up with (`gpuPacer.ts`).
 */

import { useMemo, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { TiledUploadContext } from './TiledUploadContext';
import { TiledUploadQueue, type UploadRenderer } from './TiledUploadQueue';
import { GpuPacer } from './gpuPacer';
import { webglFence } from './webglFence';
import { webglUploadRenderer } from './webglUploadRenderer';
import { useContextRestores } from '../hooks/useContextRestores';
import { useDisposeOnRelease } from '../useDisposeOnRelease';

/**
 * Upload time a frame may spend, half of a 60 Hz frame. The other half stays for
 * the render, so a frame with bands in it still makes its vsync.
 */
const FRAME_UPLOAD_BUDGET_MS = 8;

// The GPU may finish a window before the next frame. Spend only what remains of this frame's budget.
function frameUploads(renderer: UploadRenderer, pacer: GpuPacer) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let deadline = 0;
  const cancel = () => {
    if (timer === undefined) return;
    clearInterval(timer);
    timer = undefined;
    deadline = 0;
  };
  const resume = () => {
    if (!queue.hasPending) return cancel();
    if (!deadline) return;
    const left = deadline - performance.now();
    // Let the browser poll the fence between tasks. Try once, within the original frame budget.
    if (left > FRAME_UPLOAD_BUDGET_MS - 2) return;
    deadline = 0;
    if (left >= 1) queue.tick(left);
    if (!queue.hasPending) cancel();
  };
  const queue = new TiledUploadQueue(renderer, undefined, pacer, () => {
    timer ??= setInterval(resume, FRAME_UPLOAD_BUDGET_MS / 2);
  });
  return {
    queue,
    advance() {
      const started = queue.hasPending ? performance.now() : 0;
      deadline = queue.tick(FRAME_UPLOAD_BUDGET_MS) ? started + FRAME_UPLOAD_BUDGET_MS : 0;
      if (!queue.hasPending) cancel();
    },
    dispose: cancel,
  };
}

export function TiledUploadDriver({ children }: { children: ReactNode }) {
  const renderer = useThree((state) => state.gl);
  const generation = useContextRestores(renderer);
  const pacer = useMemo(
    () => new GpuPacer(() => webglFence(renderer.getContext() as WebGL2RenderingContext)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restored GPU storage needs its own fences.
    [renderer, generation]
  );
  const frames = useMemo(() => frameUploads(webglUploadRenderer(renderer), pacer), [renderer, pacer]);
  useDisposeOnRelease(pacer);
  useDisposeOnRelease(frames.queue);
  useDisposeOnRelease(frames);
  useFrame(frames.advance);
  return <TiledUploadContext.Provider value={frames.queue}>{children}</TiledUploadContext.Provider>;
}
