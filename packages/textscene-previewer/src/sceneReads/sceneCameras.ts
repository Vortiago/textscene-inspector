import { useMemo } from 'react';
import { useTreeSnapshot } from '@textscene/utils/sceneRead';
import type { CameraState, Scene } from '@textscene/renderer';

const camerasText = (scene: Scene): string => JSON.stringify([...scene.cameras().values()]);

/** Each camera of the scene by live path: its viewport, whether it is current, and whether it can be. */
export function useSceneCameras(scene: Scene): ReadonlyMap<string, CameraState> {
  // A string snapshot, since the scene builds a new map on each read.
  const snapshot = useTreeSnapshot(scene, camerasText);
  return useMemo(
    () => new Map((JSON.parse(snapshot) as CameraState[]).map((camera) => [camera.path, camera])),
    [snapshot]
  );
}
