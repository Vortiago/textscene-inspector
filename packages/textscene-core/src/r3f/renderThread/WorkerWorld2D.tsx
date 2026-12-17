import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { World2DContents } from '../world2D/World2DContents.js';
import { World2DCamera } from '../world2D/world2DCamera.js';
import { UNFITTED_VIEW, type StageView } from '../world2D/stageView.js';
import {
  createStage2D,
  FocusSelection2D,
  Stage2DProvider,
  type Stage2D,
} from '../editorView/Canvas2DStage/FocusSelection2D.js';
import { createEditRects, EditRectsProvider } from '../editRect/editRects.js';
import { createWindowFrames, WindowFramesProvider } from '../editRect/windowFrames.js';
import { Selection2D } from '../editorView/Canvas2DStage/Selection2D.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { useRootScene } from '../hooks/useRootScene.js';
import { FirstLoadHold } from '../firstLoad/FirstLoadHold.js';
import { useSentStore } from './mirroredStore.js';
import { CanvasViewReport } from '../viewStatus/CanvasViewReport.js';
import type { ProjectViewportSize } from '../../parser/projectSettingsParser.js';
import type { WorkerChannel } from './portChannel.js';
import type { SelectionMarker2D } from '../editorView/Canvas2DStage/selectionMarker2D.js';

export interface World2DProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    events: {
      viewportSize2D: ProjectViewportSize;
      drawnView2D: StageView;
      selectionMarker2D: SelectionMarker2D | null;
    };
    serves: Record<never, never>;
  };
}

/** What the worker keeps of a 2D stage between renders: the page's view and the world's reads. */
export interface World2D {
  view: ExternalStore<StageView>;
  stage2D: Stage2D;
  /** One instance for the stage's life: R3F replaces its camera when the option changes. */
  camera: World2DCamera;
}

export function createWorld2D(): World2D {
  return { view: createExternalStore(UNFITTED_VIEW), stage2D: createStage2D(), camera: new World2DCamera() };
}

// One array for every render: a new one each render would re-render the memoised world.
const NO_ENTRIES: readonly never[] = [];

/** As `Canvas2DStage`'s world, with the project's viewport size sent to the page's chrome. */
export function WorkerWorld2D({
  world,
  channel,
}: {
  world: World2D;
  channel: WorkerChannel<World2DProtocol>;
}) {
  const { rootScene, nodes } = useRootScene();
  const { viewportSize } = useProjectSettings();
  const [editRects] = useState(createEditRects);
  const [windowFrames] = useState(createWindowFrames);
  useEffect(() => channel.send('viewportSize2D', viewportSize), [channel, viewportSize]);
  return (
    <Stage2DProvider stage={world.stage2D}>
      <EditRectsProvider rects={editRects}>
        <WindowFramesProvider frames={windowFrames}>
          <World2DContents
            nodes={nodes ?? rootScene?.nodes ?? NO_ENTRIES}
            internalResources={rootScene?.internalResources ?? NO_ENTRIES}
            externalResources={rootScene?.externalResources ?? NO_ENTRIES}
            editableInstances={rootScene?.editableInstances}
            view={world.view}
          >
            <FocusSelection2D />
            <Selection2D />
          </World2DContents>
          <ReportDrawnView view={world.view} channel={channel} />
          <ReportSelectionMarker stage2D={world.stage2D} channel={channel} />
          <FirstLoadHold />
          <CanvasViewReport />
        </WindowFramesProvider>
      </EditRectsProvider>
    </Stage2DProvider>
  );
}

/** Tells the page each view a frame draws, in that frame, so its chrome moves with the world. */
function ReportDrawnView({
  view,
  channel,
}: {
  view: ExternalStore<StageView>;
  channel: WorkerChannel<World2DProtocol>;
}) {
  const reported = useRef<StageView | null>(null);
  useFrame(() => {
    const drawn = view.get();
    if (drawn === reported.current) return;
    reported.current = drawn;
    channel.send('drawnView2D', drawn);
  });
  return null;
}

/** Tells the page each selection marker the world writes, so the page's chrome draws it with the frame. */
function ReportSelectionMarker({
  stage2D,
  channel,
}: {
  stage2D: Stage2D;
  channel: WorkerChannel<World2DProtocol>;
}) {
  const send = useCallback(
    (marker: SelectionMarker2D | null) => channel.send('selectionMarker2D', marker),
    [channel]
  );
  useSentStore(stage2D.selectionMarker, send);
  return null;
}
