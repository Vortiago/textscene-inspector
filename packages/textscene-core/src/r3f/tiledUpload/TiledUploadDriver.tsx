/**
 * Mounted once inside each `<Canvas>`: it owns the canvas's tiled upload queue,
 * provides it to the consumers below, and advances it every frame at the pace the
 * GPU keeps up with (`gpuPacer.ts`).
 */

import { useMemo, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { TiledUploadContext } from './TiledUploadContext';
import { TiledUploadQueue } from './TiledUploadQueue';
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
function frameUploads(queue: TiledUploadQueue) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline = 0;
  const cancel = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };
  const resume = () => {
    timer = undefined;
    const left = deadline - performance.now();
    if (left >= 1) queue.tick(left);
  };
  return {
    advance() {
      cancel();
      if (queue.hasPending) deadline = performance.now() + FRAME_UPLOAD_BUDGET_MS;
      if (!queue.tick(FRAME_UPLOAD_BUDGET_MS) || !queue.hasPending) return;
      const left = deadline - performance.now();
      // Leave at least a millisecond for the GPU and a millisecond for the next writes.
      if (left >= 2) timer = setTimeout(resume, left / 2);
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
  const queue = useMemo(
    () => new TiledUploadQueue(webglUploadRenderer(renderer), undefined, pacer),
    [renderer, pacer]
  );
  useDisposeOnRelease(pacer);
  useDisposeOnRelease(queue);
  const frames = useMemo(() => frameUploads(queue), [queue]);
  useDisposeOnRelease(frames);
  useFrame(frames.advance);
  return <TiledUploadContext.Provider value={queue}>{children}</TiledUploadContext.Provider>;
}
