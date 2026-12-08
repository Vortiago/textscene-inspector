import type * as THREE from 'three';
import { createBackBuffers, type BackBufferPass } from '../../shaders/spatial/backBuffers.js';
import type { BackBufferTextures } from '../../shaders/spatial/spatialBindings.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import type { RenderStep } from '../frameProfile/frameStats.js';
import { handPathNormalRoughnessDraws } from '../screenSpaceEffects/normalRoughnessPrepass.js';
import { backBufferMountOf, type MadeBackBuffers } from './SceneBackBuffers.js';

const STEP_OF: Readonly<Record<BackBufferPass, RenderStep>> = {
  'normal-roughness': 'Normal-roughness prepass',
  copy: 'Back buffer copy',
};

function timed(renderer: THREE.WebGLRenderer, pass: BackBufferPass, draw: () => void): void {
  withFrameStep(renderer, STEP_OF[pass], draw);
}

/**
 * The buffers a spatial shader in `scene` reads, or nothing until a render has reached their passes.
 * @perFrame
 */
export function sceneBackBuffers(scene: THREE.Scene): BackBufferTextures | undefined {
  const mount = backBufferMountOf(scene);
  if (!mount) return undefined;
  if (!mount.made) {
    // Made inside a render, so the passes start with the next frame, which the mount asks for.
    mount.made = madeBackBuffers(scene, mount.gl);
    mount.invalidate();
  }
  return mount.made.hasStarted ? mount.made.textures : undefined;
}

/** @notPerFrame it runs once for each scene, on its first render */
function madeBackBuffers(scene: THREE.Scene, gl: THREE.WebGLRenderer): MadeBackBuffers {
  const buffers = createBackBuffers({ unsetNormalRoughness: handPathNormalRoughnessDraws(gl), timed });
  scene.add(buffers.first, buffers.last);
  return {
    textures: buffers.textures,
    get hasStarted() {
      return buffers.hasStarted;
    },
    dispose: () => {
      scene.remove(buffers.first, buffers.last);
      buffers.dispose();
    },
  };
}
