import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useViewShow } from '../viewShow/ViewShowContext.js';
import { useViewportDescription } from '../viewportRender/viewportDescriptionContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useSceneAnswer } from '../sceneRead.js';
import { NOTHING_YIELDED, previewYieldOf } from '../../godot/editorPreview/previewYield.js';
import { previewYield, type PreviewToggles } from './godotPreviewLighting.js';

/** Null until the scene's answer lands, so no frame draws a preview the scene takes away. */
export function usePreviewYield(): PreviewToggles | null {
  const { previewSun, previewEnvironment } = useViewShow();
  const previews = useViewportDescription().previewsEnvironment;
  const scene = useOptionalHierarchy()?.scene;
  const sun = previews && previewSun;
  const environment = previews && previewEnvironment;
  // With no preview toggled on, the answer changes nothing, so nothing asks or waits for it.
  const isAsked = scene !== undefined && (sun || environment);
  const answer = useSceneAnswer(isAsked ? scene : undefined, previewYieldOf);
  useAwaitedYieldReport(isAsked && !answer?.isCurrent);
  return useMemo(() => {
    if (!isAsked) return { sun, environment };
    if (!answer) return null;
    // A value of null means the scene has no root yet, which holds nothing.
    return previewYield(answer.value ?? NOTHING_YIELDED, { sun, environment });
  }, [isAsked, answer, sun, environment]);
}

/** Written only by `useAwaitedYieldReport`. False while no root world reads the scene. */
const AwaitedYieldContext = createContext<{ current: boolean } | null>(null);

export function AwaitedYieldProvider({ children }: { children: ReactNode }) {
  const [awaited] = useState(() => ({ current: false }));
  return <AwaitedYieldContext.Provider value={awaited}>{children}</AwaitedYieldContext.Provider>;
}

function useAwaitedYieldReport(isAwaited: boolean): void {
  const awaited = useContext(AwaitedYieldContext);
  useLayoutEffect(() => {
    if (!awaited) return undefined;
    awaited.current = isAwaited;
    return () => {
      awaited.current = false;
    };
  }, [awaited, isAwaited]);
}

/** Null outside an `AwaitedYieldProvider`, where no frame waits for the scene's answer. */
export function useAwaitedYield(): { readonly current: boolean } | null {
  return useContext(AwaitedYieldContext);
}
