import { useMemo, useRef } from 'react';
import type { HeardStatusStore } from '../TscnPreviewShell/previewViewStatus.js';
import { hasEditorPose } from './editorPoses.js';
import type { Openings } from './openings.js';
import { useFrameOnOpen } from './useFrameOnOpen.js';
import { useOpeningPose, type OpeningPoseProps } from './useOpeningPose.js';
import { useStoredPose } from './useStoredPose.js';

interface SceneOpeningProps extends OpeningPoseProps {
  heard: HeardStatusStore;
}

/** Each scene opens at the pose its editor camera was left at, as Godot's editor state does. */
export function SceneOpening(props: SceneOpeningProps) {
  const { rootScenePath, hasScene, view, heard } = props;
  // Written only by useOpeningPose, and cleared by a new scene. By camera, as a new mode's view comes late.
  const openings = useRef<Openings>({ scene: rootScenePath, cameras: new Map() });
  // Read once per scene, as a pose stored after the opening must not stop the fit of a scene first seen.
  const opensAtStoredPose = useMemo(() => hasEditorPose(rootScenePath, 'Camera3D'), [rootScenePath]);
  useOpeningPose(props, openings);
  useFrameOnOpen({ rootScenePath, canFrame: hasScene && !opensAtStoredPose, view, heard });
  useStoredPose(rootScenePath, view, openings);
  return null;
}
