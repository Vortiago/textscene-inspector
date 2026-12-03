import { act, render, screen, type RenderResult } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Scene, UndrawnNode } from '@textscene/renderer';
import { ROOT_WINDOW_PATH } from '@textscene/core/godot';
import { EMPTY_VIEW_STATUS } from '../testing/viewStatus.testkit';
import { createExternalStore } from '@textscene/utils/externalStore';
import { useSelectPath } from '../TscnPreviewShell/previewSelection';
import { PanelProviders } from '../TscnPreviewShell/previewPanels.testkit';
import { PreviewViewStatusProvider } from '../TscnPreviewShell/previewViewStatus';
import { TestPreviewCamera } from '../TscnPreviewShell/previewCamera.testkit';
import { openTreeScene, type TreeFiles } from '../SceneTreeViewer/sceneTree.testkit';
import { NodeDetailsPanel } from './NodeDetailsPanel';

export interface InspectorOptions {
  readonly files?: TreeFiles;
  readonly rootScenePath?: string;
  /** What the shell's view reports it does not draw. */
  readonly undrawn?: readonly UndrawnNode[];
  readonly onCopyNodePath?: (nodePath: string) => void;
  /** Mounts the shell's camera preview, which the Camera3D Preview checkbox drives. */
  readonly hasPreviewCamera?: boolean;
  /** Called with the scene before the panel renders, so a test can spy on a node's handle. */
  readonly beforeRender?: (scene: Scene) => void;
}

function Selector({ path }: { path: string | null }) {
  const selectPath = useSelectPath();
  return <button data-testid="select-node" onClick={() => selectPath(path)} />;
}

/** Selects the node at the live path `selected` once the scene holds it, and waits for its heading. */
export async function renderInspector(
  source: string,
  selected: string | null,
  options: InspectorOptions = {}
): Promise<RenderResult & { readonly scene: Scene }> {
  const {
    files,
    rootScenePath,
    undrawn = [],
    onCopyNodePath,
    hasPreviewCamera = false,
    beforeRender,
  } = options;
  const scene = openTreeScene(source, files, rootScenePath);
  beforeRender?.(scene);
  const status = createExternalStore({ status: { ...EMPTY_VIEW_STATUS, undrawn }, round: 0 });
  const panel: ReactNode = (
    <>
      <NodeDetailsPanel scene={scene} onCopyNodePath={onCopyNodePath} />
      <Selector path={selected} />
    </>
  );
  const rendered = render(
    <PreviewViewStatusProvider value={status}>
      <PanelProviders scene={scene}>
        {hasPreviewCamera ? <TestPreviewCamera>{panel}</TestPreviewCamera> : panel}
      </PanelProviders>
    </PreviewViewStatusProvider>
  );
  if (selected !== null) {
    await vi.waitFor(() => expect(scene.getNodeOrNull(`${ROOT_WINDOW_PATH}/${selected}`)).not.toBeNull());
    await act(async () => screen.getByTestId('select-node').click());
    await screen.findByRole('heading', { name: scene.getNode(`${ROOT_WINDOW_PATH}/${selected}`).name });
  }
  return { scene, ...rendered };
}
