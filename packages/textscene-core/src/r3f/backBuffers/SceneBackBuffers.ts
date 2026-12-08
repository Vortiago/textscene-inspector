import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { BackBufferTextures } from '../../shaders/spatial/spatialBindings.js';

/** A scene's back buffers, which the first spatial shader drawn in it makes. */
export interface MadeBackBuffers {
  readonly textures: BackBufferTextures;
  /** Whether a render has reached the buffers' passes, so a reader finds filled copies. */
  readonly hasStarted: boolean;
  readonly dispose: () => void;
}

/** Where a scene's back buffers go: `made` stays unset until a spatial shader draws in the scene. */
export interface BackBufferMount {
  readonly gl: THREE.WebGLRenderer;
  readonly invalidate: () => void;
  made?: MadeBackBuffers;
}

/** Written only by `useSceneBackBuffers`, while its scene is mounted. */
// eslint-disable-next-line no-restricted-syntax -- The hook writes and deletes its entry, which perObject does not do.
const mounts = new WeakMap<THREE.Scene, BackBufferMount>();

/**
 * The mount of `scene`, or nothing for a scene no hook mounts.
 * @perFrame
 */
export const backBufferMountOf = (scene: THREE.Scene): BackBufferMount | undefined => mounts.get(scene);

/** Lets a spatial shader in `scene` make the buffers it reads, loaded with it. Null mounts none. */
export function useSceneBackBuffers(scene: THREE.Scene | null): void {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!scene) return undefined;
    const mount: BackBufferMount = { gl, invalidate };
    mounts.set(scene, mount);
    return () => {
      mounts.delete(scene);
      mount.made?.dispose();
    };
  }, [scene, gl, invalidate]);
}
