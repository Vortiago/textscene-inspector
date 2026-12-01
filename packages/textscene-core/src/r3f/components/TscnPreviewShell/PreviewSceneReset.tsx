import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Scene } from '../../../scene/openScene.js';
import { usePreviewCamera } from './previewCamera.js';
import { usePreviewSelection } from './previewSelection.js';
import { useExpandedRowActions } from './expandedRows.js';

/** A new text clears the selection, the expanded rows and the camera preview. The first clears nothing. */
export function PreviewSceneReset({ scene }: { scene: Scene }) {
  const { sceneGraph } = useSyncExternalStore(scene.subscribe, scene.parse);
  const endCameraPreview = usePreviewCamera()?.endPreview;
  const select = usePreviewSelection()?.select;
  const collapseRows = useExpandedRowActions().clear;
  const lastGraph = useRef(sceneGraph);
  useEffect(() => {
    const last = lastGraph.current;
    lastGraph.current = sceneGraph;
    if (last === null || sceneGraph === null || last === sceneGraph) return;
    select?.(null);
    collapseRows();
    // The old scene's Camera3D is gone. Ending the preview lets FrameOnOpen frame the new scene.
    endCameraPreview?.();
  }, [sceneGraph, select, collapseRows, endCameraPreview]);
  return null;
}
