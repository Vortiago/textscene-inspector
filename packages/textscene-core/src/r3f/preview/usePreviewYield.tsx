import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useViewShow } from '../viewShow/ViewShowContext';
import { useViewportDescription } from '../viewportRender/viewportDescriptionContext';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useSceneAnswer } from '../sceneRead.js';
import { NOTHING_YIELDED, previewYieldOf } from '../../godot/editor/previewYield.js';
import { previewYield, type PreviewToggles } from './godotPreviewLighting';

/**
 * Which previews the root world mounts, from the scene's `find_children` answer. Null before the
 * first answer lands, so no frame shows a preview the scene takes away. A view with no scene
 * yields nothing.
 */
export function usePreviewYield(): PreviewToggles | null {
  const { previewSun, previewEnvironment } = useViewShow();
  const previews = useViewportDescription().previewsEnvironment;
  const scene = useOptionalHierarchy()?.scene;
  const answer = useSceneAnswer(scene, previewYieldOf);
  const sun = previews && previewSun;
  const environment = previews && previewEnvironment;
  // With no preview toggled on, the answer changes nothing, so nothing waits for it.
  const isAsked = scene !== undefined && (sun || environment);
  useAwaitedYieldReport(isAsked && !answer?.isCurrent);
  const held = isAsked ? answer && (answer.value ?? NOTHING_YIELDED) : NOTHING_YIELDED;
  return useMemo(() => held && previewYield(held, { sun, environment }), [held, sun, environment]);
}

/** Written only by `useAwaitedYieldReport`. False while no root world reads the scene. */
const AwaitedYieldContext = createContext<{ current: boolean } | null>(null);

/** Holds whether the root world waits for the scene's answer, for the view's frame report. */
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

/** Whether the next frame draws previews the scene has not answered for yet. */
export function useAwaitedYield(): () => boolean {
  const awaited = useContext(AwaitedYieldContext);
  return () => awaited?.current ?? false;
}
