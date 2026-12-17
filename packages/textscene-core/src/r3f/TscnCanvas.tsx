import * as logger from '@textscene/utils/logger';
import { lazy, useCallback, useState, Suspense, memo, type Ref } from 'react';
import { TscnSceneProvider } from './TscnSceneProvider.js';
import type { Scene } from '../scene/openScene.js';
import type { ViewportMode } from './viewportMode.js';
import type { ViewShow, ViewQuality } from '@textscene/utils/viewShow';
import { HostSelection, type HostSelectionProps } from './hostSelection/HostSelection.js';
import { StatusChangeReporter } from './viewStatus/StatusChangeReporter.js';
import type { ViewStatus } from './viewStatus/viewStatus.js';
import { ViewScope } from './ViewScope.js';
import { RenderThreadCanvas } from './renderThread/RenderThreadCanvas.js';
import type { RenderWorkerHandle } from './renderThread/renderThread.js';
import { Editor2DStage, EditorCanvas } from './editorView/EditorStages.js';

import { ViewRef, type CanvasView } from './ViewRef.js';
import { assertLoadedCamera } from './viewCamera.js';

export type { CanvasView };

const GameView = lazy(() => import('./gameView/GameView.js').then((m) => ({ default: m.GameView })));

export interface TscnCanvasProps extends Omit<HostSelectionProps, 'children'> {
  /** The scene `openScene` gave. Every view of it shares its parse and its resource loader. */
  scene: Scene;
  /** `3D` by default. A change replaces the stage, so one canvas is live. */
  mode?: ViewportMode;
  /** `false` draws only the frames a load, a settle or a capture needs. Without it, the host decides. */
  visible?: boolean;
  /** As `mountScene`'s `camera`. Without it, the host decides. */
  camera?: string | null;
  /** The editor helpers the 3D and 2D modes draw. A key left out has its default. */
  show?: Partial<ViewShow>;
  quality?: Partial<ViewQuality>;
  /** The class of the element the view fills. */
  className?: string;
  /** As `mountScene`'s `onStatusChange`. */
  onStatusChange?: ((status: ViewStatus) => void) | null;
  /** The view's answers, as `mountScene` gives them. Props change the view. */
  ref?: Ref<CanvasView>;
  /** Read once at mount. Without it, or once the worker fails, the page draws the view itself. */
  renderWorker?: (() => RenderWorkerHandle) | null;
}

export function TscnCanvas({ renderWorker, ...props }: TscnCanvasProps) {
  const [failure, setFailure] = useState<string | null>(null);
  if (!renderWorker || failure !== null) return <PageThreadCanvas {...props} />;
  const fail = (reason: string) => {
    logger.warn(`[TscnCanvas] the page draws the view itself: ${reason}`);
    setFailure(reason);
  };
  return <RenderThreadCanvas {...props} renderWorker={renderWorker} onFailure={fail} />;
}

function PageThreadCanvas({
  scene,
  mode = '3D',
  visible,
  camera,
  selected,
  onSelect,
  show,
  quality,
  className,
  onStatusChange,
  ref,
}: Omit<TscnCanvasProps, 'renderWorker'>) {
  const view = (
    <View
      scene={scene}
      visible={visible}
      show={show}
      quality={quality}
      mode={mode}
      camera={camera}
      className={className}
      viewRef={ref}
      onStatusChange={onStatusChange}
    />
  );
  const stage = (
    // The In-game mode takes no pointer, and the 2D mode picks no node yet.
    <HostSelection selected={selected} onSelect={mode === '3D' ? onSelect : undefined}>
      {view}
    </HostSelection>
  );
  return <TscnSceneProvider scene={scene}>{stage}</TscnSceneProvider>;
}

type ViewProps = Pick<
  TscnCanvasProps,
  'scene' | 'visible' | 'quality' | 'show' | 'mode' | 'camera' | 'className' | 'onStatusChange'
> & {
  viewRef?: Ref<CanvasView>;
};

// A memo: the previewer gives a new `selected` per hovered row, which renders the selection alone.
const View = memo(function View({
  scene,
  visible,
  show,
  quality,
  mode = '3D',
  camera,
  className,
  viewRef,
  onStatusChange,
}: ViewProps) {
  const assertCamera = useCallback((path: string) => assertLoadedCamera(scene, path), [scene]);
  return (
    <ViewScope visible={visible} show={show} quality={quality} mode={mode}>
      {stageOf({ mode, camera, className })}
      {viewRef && (
        <ViewRef viewRef={viewRef} mode={mode} camera={camera} scene={scene} assertCamera={assertCamera} />
      )}
      {onStatusChange && <StatusChangeReporter onStatusChange={onStatusChange} />}
    </ViewScope>
  );
});

function stageOf({ mode, camera, className }: Pick<TscnCanvasProps, 'mode' | 'camera' | 'className'>) {
  if (mode === 'in-game') return <GameStage className={className} />;
  if (mode === '2D') return <Editor2DStage className={className} />;
  return <EditorCanvas className={className} camera={camera} />;
}

// The game stage loads on demand, so a host that never shows it keeps it out of its first chunk.
function GameStage({ className }: { className?: string }) {
  return (
    <Suspense fallback={null}>
      <GameView className={className} />
    </Suspense>
  );
}
