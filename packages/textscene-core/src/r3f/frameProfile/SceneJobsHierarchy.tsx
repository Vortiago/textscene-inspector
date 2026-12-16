import { useId, useMemo, type ReactNode } from 'react';
import type { Scene } from '../../scene/openScene.js';
import { HierarchyProvider } from '../contexts/HierarchyContext.js';
import { useSceneJobs } from './useSceneJobs.js';

/** The scene and jobs the job panel reads, for an overlay with no scene above it, as a worker's view has. */
export function SceneJobsHierarchy({ scene, children }: { scene: Scene; children: ReactNode }) {
  const panelId = useId();
  const jobs = useSceneJobs(scene);
  const value = useMemo(() => ({ scene, sceneGraph: null, panelId, jobs }), [scene, panelId, jobs]);
  return <HierarchyProvider value={value}>{children}</HierarchyProvider>;
}
