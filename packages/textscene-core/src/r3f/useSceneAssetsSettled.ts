import { useCallback, useSyncExternalStore } from 'react';
import { useViewWork } from '../resources/ResourceLoaderContext.js';
import { isViewWorking, subscribeSceneWork } from './sceneWork.js';

/** Whether the resources, textures, fonts and code a scene draws with have arrived, shell or not. */
export function useSceneAssetsSettled(): boolean {
  const work = useViewWork();
  const subscribe = useCallback((onChange: () => void) => subscribeSceneWork(work, onChange), [work]);
  const isSettled = () => !isViewWorking(work);
  return useSyncExternalStore(subscribe, isSettled, isSettled);
}
