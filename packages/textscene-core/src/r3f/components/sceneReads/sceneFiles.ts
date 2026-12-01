import { useSceneSnapshot } from '@textscene/utils/sceneRead';
import type { Scene, SceneFile } from '../../renderer.js';

const NO_FILES: readonly SceneFile[] = [];

/** `scene.files()`, rendered again on each change. No files without a scene. */
export function useSceneFiles(scene: Scene | undefined): readonly SceneFile[] {
  return useSceneSnapshot(scene, (current) => current.files(), NO_FILES);
}
