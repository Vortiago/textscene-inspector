import { useEffect, useRef } from 'react';
import type { SceneGraph } from '../core/SceneGraph.js';
import { useSelection } from './contexts/SelectionContext.js';

interface SceneChangeResetterProps {
  sceneGraph: SceneGraph | null;
}

/** A new scene clears the selection, or the highlight draws a removed node. The first clears nothing. */
export function SceneChangeResetter({ sceneGraph }: SceneChangeResetterProps) {
  const { clearSelection } = useSelection();
  const prevSceneGraphRef = useRef<SceneGraph | null>(sceneGraph);

  useEffect(() => {
    const prev = prevSceneGraphRef.current;
    if (prev !== null && sceneGraph !== null && prev !== sceneGraph) {
      clearSelection();
    }
    prevSceneGraphRef.current = sceneGraph;
  }, [sceneGraph, clearSelection]);

  return null;
}
