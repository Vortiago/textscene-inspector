import type { ReactNode } from 'react';
import { RUNNING_GAME_SHOW, type ViewQuality, type ViewShow } from '@textscene/utils/viewShow';
import { PreviewVisibilityProvider } from './contexts/PreviewVisibilityContext.js';
import { ViewShowProvider } from './viewShow/ViewShowContext.js';
import { ViewStatusScope } from './viewStatus/ViewStatusContext.js';
import { EditorCamerasScope } from './editorView/editorCamera/EditorCamerasContext.js';
import { ViewportActionsProvider } from './contexts/ViewportActionsContext.js';
import type { ViewportMode } from './viewportMode.js';

export interface ViewScopeProps {
  visible?: boolean;
  show?: Partial<ViewShow>;
  quality?: Partial<ViewQuality>;
  mode: ViewportMode;
  children: ReactNode;
}

/** What every stage reads of its view, on the page's thread or in a render worker. */
export function ViewScope({ visible, show, quality, mode, children }: ViewScopeProps) {
  return (
    <PreviewVisibilityProvider isVisible={visible}>
      <ViewShowProvider
        show={mode === 'in-game' ? { ...show, ...RUNNING_GAME_SHOW } : show}
        quality={quality}
      >
        <ViewStatusScope>
          <EditorCamerasScope>
            <ViewportActionsProvider>{children}</ViewportActionsProvider>
          </EditorCamerasScope>
        </ViewStatusScope>
      </ViewShowProvider>
    </PreviewVisibilityProvider>
  );
}
