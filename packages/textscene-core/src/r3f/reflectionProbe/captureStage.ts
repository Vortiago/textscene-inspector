import type * as THREE from 'three';
import type { ReflectionProbeProperties } from '../../nodes/3d/reflectionprobe/types.js';
import { isAmbientLight } from '../ambientLight.js';
import { hideEditorHelpers, showObjects } from '../editorHelpers.js';

/**
 * Stages `scene` for a capture of `probe`, and answers the call that puts it back. An interior
 * capture clears to `clearColor`, the project's default clear colour.
 * @notPerFrame a capture stages the scene once for each stale probe
 */
export function stageCapture(
  scene: THREE.Scene,
  probe: Pick<ReflectionProbeProperties, 'interior'>,
  clearColor: THREE.Color
): () => void {
  const hidden = hideEditorHelpers(scene);
  const restoreEnvironment = probe.interior ? dropEnvironment(scene, clearColor) : null;
  return () => {
    restoreEnvironment?.();
    showObjects(hidden);
  };
}

function dropEnvironment(scene: THREE.Scene, clearColor: THREE.Color): () => void {
  const { environmentIntensity, background } = scene;
  const ambients: { light: THREE.Light; intensity: number }[] = [];
  scene.traverse((object) => {
    if (isAmbientLight(object)) ambients.push({ light: object, intensity: object.intensity });
  });
  // The intensity, not `environment`: a program compiles `USE_ENVMAP` from the environment.
  scene.environmentIntensity = 0;
  scene.background = clearColor;
  // Zero, not a scale by zero: an ambient of `inf` energy scales to NaN.
  for (const { light } of ambients) light.intensity = 0;
  return () => {
    scene.environmentIntensity = environmentIntensity;
    scene.background = background;
    for (const { light, intensity } of ambients) light.intensity = intensity;
  };
}
