import { useOptionalHierarchy } from './contexts/HierarchyContext.js';
import { useSceneFiles } from './hooks/useSceneFiles.js';

/** Reads the scene's files while the view is mounted, since the read starts each load the tree waits on. */
export function SceneFileWalk(): null {
  useSceneFiles(useOptionalHierarchy()?.scene);
  return null;
}
