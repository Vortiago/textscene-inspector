import { useLayoutEffect, useState } from 'react';
import { openScene, type ResourceProvider, type Scene } from '@textscene/renderer';

/** The previewer's scene, one per provider and path. Null until the effect that disposes it opens it. */
export function useScene(
  source: string | null,
  provider: ResourceProvider,
  rootScenePath: string
): Scene | null {
  const [scene, setScene] = useState<Scene | null>(null);
  useLayoutEffect(() => {
    const opened = openScene({ source: null, provider, rootScenePath });
    setScene(opened);
    return () => opened.dispose();
  }, [provider, rootScenePath]);
  useLayoutEffect(() => {
    // A new path arrives with its text, before the scene of that path opens.
    if (scene?.provider === provider && scene.rootScenePath === rootScenePath) scene.setSource(source);
  }, [scene, source, provider, rootScenePath]);
  return scene;
}
