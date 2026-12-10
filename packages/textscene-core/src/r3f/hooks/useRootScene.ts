import { useMemo } from 'react';
import { materialUseOrder, sameMaterialRanks } from '../../resources/materials/material/materialUseOrder.js';
import { useWrittenGraph } from '../contexts/HierarchyContext.js';
import { useSeatedRoots } from '../useLiveSceneTree.js';
import { useByValue } from './useByValue.js';

/** The root scene the view reads, its seated roots and its material ranks. Null before the scene loads. */
export function useRootScene() {
  const sceneGraph = useWrittenGraph();
  const rootScene = sceneGraph?.scenes.get(sceneGraph.rootScene);
  const walked = useMemo(() => rootScene && materialUseOrder(rootScene), [rootScene]);
  // Each write builds a new root scene: new ranks would make every resource reader build its resource again.
  const materialRanks = useByValue(walked, sameMaterialRanks);
  return { rootScene, nodes: useSeatedRoots() ?? null, materialRanks };
}
