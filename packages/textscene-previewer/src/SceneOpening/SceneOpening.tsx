import { useMemo, useRef } from 'react';
import type { HeardStatusStore } from '../TscnPreviewShell/previewViewStatus.js';
import { hasEditorPose } from './editorPoses.js';
import type { Openings } from './openings.js';
import { useFrameOnOpen } from './useFrameOnOpen.js';
import { useOpeningPose, type OpeningPoseProps } from './useOpeningPose.js';
import { useStoredPose } from './useStoredPose.js';

interface SceneOpeningProps extends Omit<OpeningPoseProps, 'storedScene'> {
  /** The project the scene belongs to, as Godot keeps editor state per project (editor_paths.cpp:87). */
  project: string | null;
  heard: HeardStatusStore;
}

/** Each scene opens at the pose its editor camera was left at, as Godot's editor state does. */
export function SceneOpening({ project, heard, ...opening }: SceneOpeningProps) {
  const { rootScenePath, hasScene, view } = opening;
  // Written only by useOpeningPose, and cleared by a new scene. By camera, as a new mode's view comes late.
  const openings = useRef<Openings>({ scene: rootScenePath, cameras: new Map() });
  const storedScene = useMemo(
    () => (project === null ? null : { project, rootScenePath }),
    [project, rootScenePath]
  );
  // Read once per scene, as a pose stored after the opening must not stop the fit of a scene first seen.
  const opensAtStoredPose = useMemo(
    () => storedScene !== null && hasEditorPose(storedScene, 'Camera3D'),
    [storedScene]
  );
  useOpeningPose({ ...opening, storedScene }, openings);
  useFrameOnOpen({ rootScenePath, canFrame: hasScene && !opensAtStoredPose, view, heard });
  useStoredPose(storedScene, view, openings);
  return null;
}
