import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useViewShow } from '../viewShow/ViewShowContext.js';
import { useViewportDescription } from '../viewportRender/viewportDescriptionContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useSceneAnswer } from '@textscene/utils/sceneRead';
import { NOTHING_YIELDED, previewYieldOf } from '../../godot/project/editorPreviewYield.js';
import { previewYield, type PreviewToggles } from './godotPreviewLighting.js';

/** Null while the sky waits for the first answer. After an edit the last answer holds, and the view pends. */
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
    // No preview sun draws before the answer, and the sky waits only while its toggle can show it.
    if (!answer) return environment ? null : { sun: false, environment: false };
    // A value of null means the scene has no root, or its read failed: either holds nothing to yield to.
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
