import type * as THREE from 'three';
import { setShadowPassHooks, shadowPassHooks } from './shadowPassHooks.js';

/** Installs, until `onEnd` calls back, a host that keeps `cullMask` on a camera and `layers` on an object. */
export function installMaskHost(onEnd: (restore: () => void) => void): void {
  const hooks = shadowPassHooks();
  onEnd(() => setShadowPassHooks(hooks));
  setShadowPassHooks({
    ...hooks,
    layers: (object) => object.userData.layers ?? 1,
    cameraMask: (camera) => camera.userData.cullMask,
    cameraVisibleLayers: (camera) => camera.userData.cullMask,
  });
}

/** `camera`, drawing the layers of `cullMask` in a host that `installMaskHost` installed. */
export function withMask<Camera extends THREE.Camera>(camera: Camera, cullMask: number): Camera {
  camera.userData.cullMask = cullMask;
  return camera;
}
