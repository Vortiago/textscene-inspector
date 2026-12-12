import { useMemo } from 'react';
import type { CanvasColorSpace } from '../canvasColorSpace';
import { createCanvasFrame } from '../world2D/canvasFrame';
import { useDisposeOnRelease } from '../useDisposeOnRelease';

type CanvasFrame = ReturnType<typeof createCanvasFrame>;

/** The group's buffer in the canvas's colour space. */
export function useGroupBuffer(space: CanvasColorSpace): CanvasFrame {
  const buffer = useMemo(() => createCanvasFrame(space), [space]);
  useDisposeOnRelease(buffer);
  return buffer;
}
