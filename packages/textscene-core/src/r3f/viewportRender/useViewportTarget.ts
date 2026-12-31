import { useMemo } from 'react';
import type * as THREE from 'three';
import { useRenderingMethod } from '../hooks/useRenderingMethod.js';
import { useDisposeOnRelease } from '../useDisposeOnRelease.js';

/**
 * The target `create` makes, made anew under another renderer. The hook owns and disposes it.
 *
 * @canonical The render target of a viewport pass
 */
export function useViewportTarget(create: () => THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  const renderingMethod = useRenderingMethod();
  const { target } = useMemo(() => ({ renderingMethod, target: create() }), [renderingMethod, create]);
  useDisposeOnRelease(target);
  return target;
}
