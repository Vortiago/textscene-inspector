import { useEffect, type RefObject } from 'react';
import type { CanvasView } from '@textscene/renderer';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { fixedPose2D, writePose } from './cameraPose.js';
import { readEditorPoses, type EditorCameraType, type ProjectScene } from './editorPoses.js';
import type { Openings } from './openings.js';

export interface OpeningPoseProps {
  rootScenePath: string;
  /** The scene the stored poses are kept under, or null for a scene with no project, which stores none. */
  storedScene: ProjectScene | null;
  hasScene: boolean;
  view: Pick<CanvasView, 'editorCamera'> | null;
  /** The element the view fills, which a 2D stage fills too. */
  viewArea: RefObject<HTMLElement | null>;
  /** Off pins the 2D mode's opening to the frame's origin at zoom 1, for a parity capture. */
  fitOnOpen2D: boolean;
}

/** Writes each camera's opening pose once per scene. A return to a mode keeps the pose the view kept. */
export function useOpeningPose(
  { rootScenePath, storedScene, hasScene, view, viewArea, fitOnOpen2D }: OpeningPoseProps,
  openings: RefObject<Openings>
) {
  useEffect(() => {
    const camera = view?.editorCamera;
    if (!hasScene || !camera) return undefined;
    if (openings.current.scene !== rootScenePath)
      openings.current = { scene: rootScenePath, cameras: new Map() };
    const { cameras } = openings.current;
    if (cameras.has(camera.type)) return undefined;
    cameras.set(camera.type, 'opening');
    let isCancelled = false;
    const open = async () => {
      if (isCancelled) return;
      const stored = storedScene && readEditorPoses(storedScene)[camera.type as EditorCameraType];
      // An empty state clears each editor (editor_data.cpp:332-335). A stored pose keeps no clip planes.
      if (camera.type === 'Camera3D') await camera.call('reset');
      if (stored) await writePose(camera, stored);
      else if (camera.type === 'Camera2D' && !fitOnOpen2D)
        await writePose(camera, fixedPose2D(viewArea.current));
    };
    // The stage loads on demand, so the opening lands after the stage's own.
    camera
      .treeEntered()
      .then(open)
      .catch(warnOfCameraFailure)
      // A failed opening still lands, so the user's next move of the camera is stored.
      .finally(() => {
        if (!isCancelled) cameras.set(camera.type, 'landed');
      });
    return () => {
      isCancelled = true;
      // Cleared now, not when the opening settles, so the next run of this effect opens the camera itself.
      if (cameras.get(camera.type) === 'opening') cameras.delete(camera.type);
    };
  }, [rootScenePath, storedScene, hasScene, view, viewArea, fitOnOpen2D, openings]);
}
