import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import * as logger from '@textscene/utils/logger';
import type { Scene } from '../../scene/openScene.js';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import { HostSelection, type HostSelectionProps } from '../hostSelection/HostSelection.js';

interface PathSelectionProps {
  scene: Scene;
  /** The page's selection by path: a handle cannot cross to the worker. Undefined leaves it to the view. */
  path: string | null | undefined;
  onSelect?: HostSelectionProps['onSelect'];
  children?: ReactNode;
}

/** A `HostSelection` that finds its node again on each scene change, as a replayed source can add it. */
export function PathSelection({ scene, path, onSelect, children }: PathSelectionProps) {
  const revision = useSyncExternalStore(scene.subscribe, scene.revision);
  const selected = useMemo(() => selectedHandle(scene, path, revision), [scene, path, revision]);
  return (
    <HostSelection selected={selected} onSelect={onSelect}>
      {children}
    </HostSelection>
  );
}

function selectedHandle(
  scene: Scene,
  path: string | null | undefined,
  revision: number
): NodeHandle | null | undefined {
  if (path === undefined || path === null) return path;
  // eslint-disable-next-line no-restricted-properties -- the worker's own scene, read again on each load
  const handle = scene.getNodeOrNull(path);
  if (!handle)
    logger.info(`[RenderWorker] the page outlines ${path}, which revision ${revision} does not hold`);
  return handle;
}
