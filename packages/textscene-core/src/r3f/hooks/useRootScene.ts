import { useMemo } from 'react';
import { materialUseOrder } from '../../resources/materials/material/materialUseOrder.js';
import { useWrittenGraph } from '../contexts/HierarchyContext.js';
import { useSeatedRoots } from '../useLiveSceneTree.js';

/** The root scene the view reads, its seated roots and its material ranks. Null before the scene loads. */
export function useRootScene() {
  const sceneGraph = useWrittenGraph();
  const rootScene = sceneGraph?.scenes.get(sceneGraph.rootScene);
  const materialRanks = useMemo(() => rootScene && materialUseOrder(rootScene), [rootScene]);
  return { rootScene, nodes: useSeatedRoots() ?? null, materialRanks };
}
