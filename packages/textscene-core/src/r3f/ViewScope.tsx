import type { ReactNode } from 'react';
import type { ViewQuality, ViewShow } from '@textscene/utils/viewShow';
import { stageShowOf } from './viewStage/viewStage.js';
import { PreviewVisibilityProvider } from './contexts/PreviewVisibilityContext.js';
import { ViewShowProvider } from './viewShow/ViewShowContext.js';
import { ViewStatusScope } from './viewStatus/ViewStatusContext.js';
import { NoComponentReport } from './viewStatus/NoComponentReport.js';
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
      <ViewShowProvider show={stageShowOf(mode, show)} quality={quality}>
        <ViewStatusScope>
          <NoComponentReport />
          <EditorCamerasScope>
            <ViewportActionsProvider>{children}</ViewportActionsProvider>
          </EditorCamerasScope>
        </ViewStatusScope>
      </ViewShowProvider>
    </PreviewVisibilityProvider>
  );
}
