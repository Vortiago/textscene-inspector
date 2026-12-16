import { useMemo, useSyncExternalStore } from 'react';
import type { Scene } from '../../scene/openScene.js';
import { jobStoreOf } from '../../scene/jobStore.js';
import type { JobView } from './jobRecorder.js';

/** The jobs the scene records, undefined while it records none. */
export function useSceneJobs(scene: Scene): JobView | undefined {
  const store = jobStoreOf(scene);
  const recorder = useSyncExternalStore(store.subscribe, store.get);
  return useMemo(() => recorder?.view(), [recorder]);
}
