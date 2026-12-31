/**
 * The target a 3D viewport under BG_CANVAS draws its backdrop canvas into, which the world shows as
 * its background. Made on the first draw that wants it. Freed by the first draw that does not, by a
 * change of its inputs and by the unmount.
 */

import { useCallback, useMemo } from 'react';
import type * as THREE from 'three';
import { canvasColorSpaceOf, type CanvasColorSpace } from '../canvasColorSpace';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { createSceneTarget } from '../offscreen/targets';

/** Holds the target of one set of inputs: a change of inputs makes a new, empty holder and frees this one. */
class TargetHolder {
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(private readonly create: () => THREE.WebGLRenderTarget) {}

  get(): THREE.WebGLRenderTarget {
    return (this.target ??= this.create());
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
  }
}

/** Answers the target when `wanted`, made at the first call and again after a change of size, name or space, else null. */
export function useBackdropTarget(
  width: number,
  height: number,
  name: string,
  space: CanvasColorSpace
): (wanted: boolean) => THREE.WebGLRenderTarget | null {
  const holder = useMemo(
    // The world reads its background in linear. An sRGB half-float canvas is decoded into it.
    () =>
      new TargetHolder(() =>
        readFromTop(
          createSceneTarget(width, height, `${name}::canvas`, canvasColorSpaceOf(space.storesHalfFloats))
        )
      ),
    [width, height, name, space]
  );
  useDisposeOnRelease(holder);
  return useCallback(
    (wanted: boolean) => {
      if (wanted) return holder.get();
      holder.dispose();
      return null;
    },
    [holder]
  );
}

/** The world draws its background in Godot's rows (ADR-0117), and the canvas stores its top row last. */
function readFromTop(target: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  target.texture.repeat.y = -1;
  target.texture.offset.y = 1;
  return target;
}
