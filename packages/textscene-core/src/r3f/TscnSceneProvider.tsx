import { useSyncExternalStore, useId, useMemo, useState, type ReactNode } from 'react';
import type { Scene } from '../scene/openScene.js';
import { useSceneLoader } from './sceneResourcePipeline.js';
import './sceneLiveTree.js';
import { SceneChangeResetter } from './SceneChangeResetter.js';
import { viewProviders } from './viewProviders.js';
import { useSceneFiles } from '@textscene/utils/sceneRead';
import { jobStoreOf } from '../scene/jobStore.js';

interface TscnSceneProviderProps {
  /** Every view of the scene shares its parse and its resource loader. */
  scene: Scene;
  children: ReactNode;
}

export function TscnSceneProvider({ scene, children }: TscnSceneProviderProps) {
  const panelId = useId();
  const { sceneGraph, error } = useSyncExternalStore(scene.subscribe, scene.parse);
  const [drawnScene, setDrawnScene] = useState<Scene | null>(null);
  if (!error && drawnScene !== scene) setDrawnScene(scene);
  // A text that fails after one that parsed draws nothing and keeps the view, so a typo keeps the camera.
  if (error && drawnScene !== scene) throw new Error(`expected the text of a .tscn scene, got: ${error}`);
  const store = jobStoreOf(scene);
  const recorder = useSyncExternalStore(store.subscribe, store.get);
  const jobs = useMemo(() => recorder?.view(), [recorder]);
  const hierarchyValue = useMemo(
    () => ({ sceneGraph, panelId, scene, jobs }),
    [sceneGraph, panelId, scene, jobs]
  );
  // The read of the files starts each load the tree waits on, a sub-scene's too.
  useSceneFiles(scene);
  const withProviders = viewProviders({
    hierarchyValue,
    loader: useSceneLoader(scene),
  });

  // A new parse clears the selection, or the highlight draws a removed node. A write keeps every node.
  return withProviders(
    <>
      <SceneChangeResetter sceneGraph={sceneGraph} />
      {children}
    </>
  );
}
