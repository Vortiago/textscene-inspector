import { useMemo } from 'react';
import type * as THREE from 'three';
import { useProjectRenderer } from '../hooks/useProjectRenderer.js';
import { useDisposeOnRelease } from '../useDisposeOnRelease.js';

/**
 * The target `create` makes, made anew under another renderer. The hook owns and disposes it.
 *
 * @canonical The render target of a viewport pass
 */
export function useViewportTarget(create: () => THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  const renderer = useProjectRenderer();
  const { target } = useMemo(() => ({ renderer, target: create() }), [renderer, create]);
  useDisposeOnRelease(target);
  return target;
}
