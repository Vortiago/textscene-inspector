import { useEffect, type RefObject } from 'react';
import type { CanvasView } from '@textscene/renderer';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { poseForStorage, readPose, type CapturedPose } from './cameraPose.js';
import { writeEditorPose, type EditorCameraType, type ProjectScene } from './editorPoses.js';
import { hasLanded, type Openings } from './openings.js';

/** The quiet after the last move that stores the pose: a drag, a wheel or a flight sends a stream. */
export const STORE_DELAY_MS = 300;

/** Stores the open scene's pose after each move of its camera, once the camera's opening landed. */
export function useStoredPose(
  storedScene: ProjectScene | null,
  view: Pick<CanvasView, 'editorCamera'> | null,
  openings: RefObject<Openings>
) {
  useEffect(() => {
    // The camera of the mode this effect ran in, as the getter follows a later switch.
    const camera = view?.editorCamera;
    if (!storedScene || !camera) return undefined;
    const type = camera.type as EditorCameraType;
    let isCancelled = false;
    let unstored: CapturedPose | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const store = () => {
      clearTimeout(timer);
      if (!unstored) return;
      const pose = unstored;
      unstored = null;
      try {
        writeEditorPose(storedScene, type, poseForStorage(pose));
      } catch (error) {
        warnOfCameraFailure(error);
      }
    };
    // Read at each move, not after the quiet: a new scene's opening may move the camera before then.
    const hearMove = () => {
      if (!hasLanded(openings.current, storedScene.rootScenePath, type)) return;
      readPose(camera)
        .then((pose) => {
          unstored = pose;
          clearTimeout(timer);
          if (isCancelled) store();
          else timer = setTimeout(store, STORE_DELAY_MS);
        })
        .catch(warnOfCameraFailure);
    };
    const stopObserving = camera.observe(hearMove);
    window.addEventListener('pagehide', store);
    return () => {
      isCancelled = true;
      stopObserving();
      window.removeEventListener('pagehide', store);
      store();
    };
  }, [storedScene, view, openings]);
}
