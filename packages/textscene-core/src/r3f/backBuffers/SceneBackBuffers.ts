import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { createBackBuffers, type BackBufferPass } from '../../shaders/spatial/backBuffers.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import type { RenderStep } from '../frameProfile/frameStats.js';
import type { BackBufferTextures } from '../../shaders/spatial/spatialBindings.js';
import { handPathNormalRoughnessDraws } from '../screenSpaceEffects/normalRoughnessPrepass.js';

const STEP_OF: Readonly<Record<BackBufferPass, RenderStep>> = {
  'normal-roughness': 'Normal-roughness prepass',
  copy: 'Back buffer copy',
};

function timed(renderer: THREE.WebGLRenderer, pass: BackBufferPass, draw: () => void): void {
  withFrameStep(renderer, STEP_OF[pass], draw);
}

/** Written only by `useSceneBackBuffers`, while its scene holds the buffers' sentinels. */
// eslint-disable-next-line no-restricted-syntax -- The hook writes and deletes its entry, which perObject does not do.
const backBuffersOfScene = new WeakMap<THREE.Scene, BackBufferTextures>();

/** The buffers a spatial shader in `scene` reads, or nothing for a scene that copies none. */
export const sceneBackBuffers = (scene: THREE.Scene): BackBufferTextures | undefined =>
  backBuffersOfScene.get(scene);

/** Mounts the back buffers a spatial shader in `scene` reads. Null mounts none. */
export function useSceneBackBuffers(scene: THREE.Scene | null): void {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    if (!scene) return undefined;
    const buffers = createBackBuffers({ unsetNormalRoughness: handPathNormalRoughnessDraws(gl), timed });
    scene.add(buffers.first, buffers.last);
    backBuffersOfScene.set(scene, buffers.textures);
    return () => {
      backBuffersOfScene.delete(scene);
      scene.remove(buffers.first, buffers.last);
      buffers.dispose();
    };
  }, [scene, gl]);
}
