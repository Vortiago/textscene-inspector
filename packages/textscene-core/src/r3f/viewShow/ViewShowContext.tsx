import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useIsEditorHint } from '../contexts/EditorHintContext.js';
import { useByValue } from '../hooks/useByValue.js';
import { sameData } from '../../utils/sameData.js';
import {
  DEFAULT_QUALITY,
  withQuality,
  type ViewQuality,
  DEFAULT_SHOW,
  RUNNING_GAME_SHOW,
  withShown,
  type ViewShow,
} from '@textscene/utils/viewShow';

const QualityContext = createContext<ViewQuality>(DEFAULT_QUALITY);

export function useViewQuality(): ViewQuality {
  return useContext(QualityContext);
}

/** The device's pixel ratio clamped to [1, 2], as R3F's default `dpr` takes it on a page. */
export function deviceDpr(): number {
  return Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
}

export function previewDprOf({ renderScale }: ViewQuality): number {
  return deviceDpr() * renderScale;
}

export function usePreviewDpr(): number {
  return previewDprOf(useViewQuality());
}

const ViewShowContext = createContext<ViewShow>(DEFAULT_SHOW);
ViewShowContext.displayName = 'ViewShowContext';

/** The gizmos on their own, so a gizmo re-renders for that key alone. */
const ShowGizmosContext = createContext(DEFAULT_SHOW.gizmos);
ShowGizmosContext.displayName = 'ShowGizmosContext';

/** A key `show` leaves out has its default. */
export function ViewShowProvider({
  show,
  quality,
  children,
}: {
  show?: Partial<ViewShow>;
  quality?: Partial<ViewQuality>;
  children: ReactNode;
}) {
  // By value, so a host that passes a new object of the same keys re-renders no reader.
  const value = useByValue(withShown(DEFAULT_SHOW, show), sameData);
  const settings = useByValue(withQuality(DEFAULT_QUALITY, quality), sameData);
  return (
    <QualityContext.Provider value={settings}>
      <ViewShowContext.Provider value={value}>
        <ShowGizmosContext.Provider value={value.gizmos}>{children}</ShowGizmosContext.Provider>
      </ViewShowContext.Provider>
    </QualityContext.Provider>
  );
}

/** Safe without a provider. Where the game runs, the helpers read as the game draws them. */
export function useViewShow(): ViewShow {
  const show = useContext(ViewShowContext);
  const isEditorHint = useIsEditorHint();
  return useMemo(() => (isEditorHint ? show : { ...show, ...RUNNING_GAME_SHOW }), [isEditorHint, show]);
}

export function useShowGizmos(): boolean {
  const showGizmos = useContext(ShowGizmosContext);
  const isEditorHint = useIsEditorHint();
  return showGizmos && isEditorHint;
}
