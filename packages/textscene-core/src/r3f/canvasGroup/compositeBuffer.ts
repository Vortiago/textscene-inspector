import { useMemo } from 'react';
import type * as THREE from 'three';
import type { CanvasColorSpace } from '../canvasColorSpace';
import { createCanvasFrame } from '../components/Canvas2DStage/canvasFrame';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { createCompositeMaterial } from './compositeMaterial';

type CanvasFrame = ReturnType<typeof createCanvasFrame>;

/** The group's buffer in the canvas's colour space. */
export function useGroupBuffer(space: CanvasColorSpace): CanvasFrame {
  const buffer = useMemo(() => createCanvasFrame(space), [space]);
  useDisposeOnRelease(buffer);
  return buffer;
}

/** The classic composite material that samples `buffer`. */
export function useCompositeMaterial(buffer: THREE.WebGLRenderTarget): THREE.ShaderMaterial {
  const compositeMaterial = useMemo(() => createCompositeMaterial(buffer.texture), [buffer]);
  useDisposeOnRelease(compositeMaterial);
  return compositeMaterial;
}
