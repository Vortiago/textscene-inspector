import { useCallback, useEffect, useState } from 'react';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { useExternalStoreValue } from '@textscene/utils/useExternalStore';
import { Canvas2DStage } from '../editorView/Canvas2DStage/Canvas2DStage.js';
import { projectViewportSize } from '../../parser/projectSettingsParser.js';
import { UNFITTED_VIEW, type StageView } from '../world2D/stageView.js';
import type { RenderThread } from './renderThread.js';
import type { SelectionMarker2D } from '../editorView/Canvas2DStage/selectionMarker2D.js';
import type { WorkerViewOptions } from './renderThreadMessages.js';
import { TransferredCanvas } from './TransferredCanvas.js';

interface PageStage2DProps {
  thread: RenderThread;
  scenePath: string;
  options: WorkerViewOptions;
}

export function PageStage2D({ thread, scenePath, options }: PageStage2DProps) {
  // Godot's own size until the worker resolves the project's, as the page's 2D view starts.
  const [viewportSizes] = useState(() => createExternalStore(projectViewportSize(null)));
  useEffect(() => thread.onViewportSize2D(viewportSizes.set), [thread, viewportSizes]);
  const [shownViews] = useState(() => createExternalStore(UNFITTED_VIEW));
  useEffect(() => thread.onDrawnView2D(shownViews.set), [thread, shownViews]);
  const [selectionMarkers] = useState(() => createExternalStore<SelectionMarker2D | null>(null));
  useEffect(() => thread.onSelectionMarker2D(selectionMarkers.set), [thread, selectionMarkers]);
  const viewportSize = useExternalStoreValue(viewportSizes);
  const world = useCallback(
    (view: ExternalStore<StageView>) => <World2DLayer thread={thread} view={view} options={options} />,
    [thread, options]
  );
  return (
    <Canvas2DStage
      viewportSize={viewportSize}
      scenePath={scenePath}
      reads={thread.reads2D}
      world={world}
      shownView={shownViews}
      selectionMarker={selectionMarkers}
    />
  );
}

/** Sends the worker each view the chrome moves to, after the canvas the view draws on mounts. */
function World2DLayer({
  thread,
  view,
  options,
}: {
  thread: RenderThread;
  view: ExternalStore<StageView>;
  options: WorkerViewOptions;
}) {
  useEffect(() => {
    const show = () => thread.showView2D(view.get());
    show();
    return view.subscribe(show);
  }, [thread, view]);
  return (
    // Transparent to pointer input, so the chrome's pan and zoom handlers work.
    <div style={WORLD_LAYER_STYLE}>
      <TransferredCanvas thread={thread} mode="2D" options={options} />
    </div>
  );
}

const WORLD_LAYER_STYLE = { position: 'absolute', inset: 0, pointerEvents: 'none' } as const;
