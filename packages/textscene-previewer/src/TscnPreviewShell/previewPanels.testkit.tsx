import type { ReactNode } from 'react';
import type { Scene } from '#core/scene/openScene';
import { ExpandedRowsProvider } from './expandedRows';
import { PreviewSelectionProvider } from './previewSelection';
// The view binds the Live scene tree as it loads. A test with no view binds it here.
import '#core/r3f/sceneLiveTree';

/** The shell's selection and expanded rows over `scene`, for a dock panel that a test mounts alone. */
export function PanelProviders({ scene, children }: { scene: Scene; children: ReactNode }) {
  return (
    <ExpandedRowsProvider>
      <PreviewSelectionProvider scene={scene}>{children}</PreviewSelectionProvider>
    </ExpandedRowsProvider>
  );
}
