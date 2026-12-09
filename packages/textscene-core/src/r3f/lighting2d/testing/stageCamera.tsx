import { useLayoutEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

const HALF_WIDTH = 576;
const HALF_HEIGHT = 324;

/** A default 1152x648 project window, its view starting `left` world units right of the origin. */
export function stageCamera(left = 0): THREE.OrthographicCamera {
  // `manual` keeps R3F's resize from refitting the frustum to the test canvas.
  const camera: THREE.OrthographicCamera & { manual?: boolean } = new THREE.OrthographicCamera(
    -HALF_WIDTH,
    HALF_WIDTH,
    HALF_HEIGHT,
    -HALF_HEIGHT,
    0.1,
    4000
  );
  camera.position.set(left + HALF_WIDTH, -HALF_HEIGHT, 1000);
  camera.manual = true;
  camera.updateProjectionMatrix();
  return camera;
}

/** Makes `stageCamera()` R3F's default camera, as the editor stage's camera is orthographic. */
export function StageCamera() {
  const set = useThree((s) => s.set);
  const [camera] = useState(stageCamera);
  useLayoutEffect(() => set({ camera }), [set, camera]);
  return null;
}
