import { useCallback, useState } from 'react';
import type { TscnNode, TscnExternalResource, TscnInternalResource } from '../../../parser/types.js';
import { World2DCanvas } from '../../world2D/World2DCanvas.js';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext.js';
import { createEditRects, EditRectsProvider } from '../../editRect/editRects.js';
import { createWindowFrames, WindowFramesProvider } from '../../editRect/windowFrames.js';
import { createStage2D, FocusSelection2D, Stage2DProvider, world2DReadsOf } from './FocusSelection2D.js';
import type { StageView } from '../../world2D/stageView.js';
import type { ExternalStore } from '@textscene/utils/externalStore';
import { Canvas2DStage } from './Canvas2DStage.js';
import { Selection2D } from './Selection2D.js';

/** One element for every stage, so a pan leaves the memoised world canvas alone. */
const EDITOR_PARTS = (
  <>
    <FocusSelection2D />
    <Selection2D />
  </>
);

interface PageCanvas2DStageProps {
  /** The root scene's nodes. The native canvas lays out their Control subtrees. */
  nodes: readonly TscnNode[];
  /** SubResources for StyleBox/Texture refs inside the Control canvas (ADR-0009: explicit props). */
  internalResources: readonly TscnInternalResource[];
  /** ExtResources for texture refs inside the Control canvas (ADR-0009: explicit props). */
  externalResources: readonly TscnExternalResource[];
  /** The scene's `[editable]` paths, which decide the look of a gizmo inside an instance. */
  editableInstances?: readonly string[];
  /** As `Canvas2DStage`'s: a new one is a scene opening. */
  scenePath: string;
}

export function PageCanvas2DStage({
  nodes,
  internalResources,
  externalResources,
  editableInstances,
  scenePath,
}: PageCanvas2DStageProps) {
  const { viewportSize } = useProjectSettings();
  const [stage2D] = useState(createStage2D);
  const [reads] = useState(() => world2DReadsOf(stage2D));
  const [editRects] = useState(createEditRects);
  const [windowFrames] = useState(createWindowFrames);
  const world = useCallback(
    (view: ExternalStore<StageView>) => (
      <Stage2DProvider stage={stage2D}>
        <EditRectsProvider rects={editRects}>
          <WindowFramesProvider frames={windowFrames}>
            <World2DCanvas
              nodes={nodes}
              internalResources={internalResources}
              externalResources={externalResources}
              editableInstances={editableInstances}
              view={view}
            >
              {EDITOR_PARTS}
            </World2DCanvas>
          </WindowFramesProvider>
        </EditRectsProvider>
      </Stage2DProvider>
    ),
    [stage2D, editRects, windowFrames, nodes, internalResources, externalResources, editableInstances]
  );
  return (
    <Canvas2DStage
      viewportSize={viewportSize}
      scenePath={scenePath}
      reads={reads}
      world={world}
      selectionMarker={stage2D.selectionMarker}
    />
  );
}
