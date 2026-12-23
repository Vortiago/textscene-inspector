import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import type { Scene } from '../../scene/openScene.js';
import type { TscnCanvasProps } from '../TscnCanvas.js';
import { ViewRef } from '../ViewRef.js';
import { StageRoot } from '../StageRoot.js';
import { ViewShowProvider } from '../viewShow/ViewShowContext.js';
import { picksNodes, stageShowOf } from '../viewStage/viewStage.js';
import { EditorCamerasScope, useEditorCameras } from '../editorView/editorCamera/EditorCamerasContext.js';
import { FreelookProvider, useRegisterFreelook } from '../editorView/FreelookContext.js';
import { FreelookSpeedReadout } from '../editorView/FreelookSpeedReadout/FreelookSpeedReadout.js';
import type { FreelookControl, FreelookState } from '../editorView/freelook.js';
import { createExternalStore } from '@textscene/utils/externalStore';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { StatusChangeReporter } from '../viewStatus/StatusChangeReporter.js';
import { ViewStatusSourceProvider } from '../viewStatus/ViewStatusContext.js';
import { createRenderThread, type RenderThread, type RenderWorkerHandle } from './renderThread.js';
import type { WorkerViewOptions } from './renderThreadMessages.js';
import { TransferredCanvas } from './TransferredCanvas.js';
import { PageStage2D } from './PageStage2D.js';
import { useOuterAnimationTransport } from '../contexts/AnimationTransportContext.js';
import { useFollowedSceneFiles } from '../sceneResourcePipeline.js';
import { useRunningGame } from '../runningGames.js';
import { SelectedPathScope } from '../contexts/SelectionContext.js';
import { liveNodePathOf } from '../../scene/nodePathWalk.js';
import { whenNodeLoads } from '../../scene/whenNodeLoads.js';
import { useByValue } from '../hooks/useByValue.js';
import { sameData } from '../../utils/sameData.js';

export interface RenderThreadCanvasProps extends TscnCanvasProps {
  renderWorker: () => RenderWorkerHandle;
  /** The worker failed, so the page draws the view from then on. */
  onFailure(reason: string): void;
}

/** A `TscnCanvas` whose stage a render worker draws. The page keeps the chrome, the status and the input. */
export function RenderThreadCanvas({
  scene,
  renderWorker,
  onFailure,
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
}: RenderThreadCanvasProps) {
  const started = useRenderThread(renderWorker, onFailure);
  const thread = started?.thread ?? null;
  useEffect(() => thread?.showScene(scene), [thread, scene]);
  useSelectionFrom(thread, scene, onSelect);
  useFollowedSceneFiles(scene);
  useRunningGame(mode === 'in-game' ? scene : null);
  const transport = useOuterAnimationTransport();
  useEffect(() => thread?.showTransport(transport), [thread, transport]);
  const built = useMemo<WorkerViewOptions>(
    () => ({
      visible,
      camera,
      show,
      quality,
      selected: selected === undefined ? undefined : (selected?.path ?? null),
      hasOnSelect: picksNodes(mode) && !!onSelect,
    }),
    [visible, camera, show, quality, selected, mode, onSelect]
  );
  // Each sent update counts as a change, so an inline `show` or `onSelect` would keep the view pending.
  const options = useByValue(built, sameData);
  if (!thread)
    return (
      <StageRoot className={className} scene={scene}>
        {null}
      </StageRoot>
    );
  return (
    <ViewStatusSourceProvider source={thread.status}>
      <ViewShowProvider show={stageShowOf(mode, show)} quality={quality}>
        <EditorCamerasScope>
          <WorkerCameras thread={thread} />
          <StageRoot className={className} scene={scene}>
            <FreelookProvider>
              {mode === '2D' ? (
                <SelectedPathScope path={liveNodePathOf(selected?.path)}>
                  <PageStage2D
                    key={started!.id}
                    thread={thread}
                    scenePath={scene.rootScenePath}
                    options={options}
                  />
                </SelectedPathScope>
              ) : (
                <TransferredCanvas
                  key={`${started!.id}:${mode}`}
                  thread={thread}
                  mode={mode}
                  options={options}
                />
              )}
              {mode === '3D' && <WorkerFreelook thread={thread} />}
              {mode === '3D' && <FreelookSpeedReadout />}
            </FreelookProvider>
          </StageRoot>
          {ref && (
            <ViewRef
              viewRef={ref}
              mode={mode}
              camera={camera}
              scene={scene}
              assertCamera={thread.assertCamera}
            />
          )}
          {onStatusChange && <StatusChangeReporter onStatusChange={onStatusChange} />}
        </EditorCamerasScope>
      </ViewShowProvider>
    </ViewStatusSourceProvider>
  );
}

/** Numbers each started thread, so its canvas is an element of its own. */
let lastThreadId = 0;

/** One worker for the view's life, through edits and mode switches. Null until the first effect. */
function useRenderThread(renderWorker: () => RenderWorkerHandle, onFailure: (reason: string) => void) {
  const [thread, setThread] = useState<{ thread: RenderThread; id: number } | null>(null);
  const latestFailure = useRef(onFailure);
  useLayoutEffect(() => {
    latestFailure.current = onFailure;
  }, [onFailure]);
  // `renderWorker` is read once: a new function from each host render must not start a new worker.
  const start = useRef(renderWorker);
  useEffect(() => {
    let worker: RenderWorkerHandle;
    try {
      worker = start.current();
    } catch (error) {
      latestFailure.current(`the render worker did not start: ${String(error)}`);
      return undefined;
    }
    const started = createRenderThread(worker);
    started.onFailure((reason) => latestFailure.current(reason));
    setThread({ thread: started, id: ++lastThreadId });
    return () => started.dispose();
  }, []);
  return thread;
}

/** A click in the worker's stage names a node by path, which the page's scene resolves once it loads it. */
function useSelectionFrom(
  thread: RenderThread | null,
  scene: Scene,
  onSelect: ((node: NodeHandle | null) => void) | null | undefined
) {
  const latest = useRef({ scene, onSelect });
  useLayoutEffect(() => {
    latest.current = { scene, onSelect };
  }, [scene, onSelect]);
  useEffect(() => {
    if (!thread) return undefined;
    let pick = new AbortController();
    const stopListening = thread.onSelect((path) => {
      pick.abort(new Error('expected the pick to resolve, got a newer one'));
      pick = new AbortController();
      const { scene: picked, onSelect: select } = latest.current;
      if (path === null) return select?.(null);
      const { signal } = pick;
      whenNodeLoads(picked, path, signal).then(
        (node) => !signal.aborted && latest.current.scene === picked && latest.current.onSelect?.(node),
        // A newer pick or the unmount replaced this one, which then says nothing.
        () => {}
      );
    });
    return () => {
      stopListening();
      pick.abort(new Error('expected the pick to resolve, got an unmounted view'));
    };
  }, [thread]);
}

/** The page's camera nodes answer through the worker's while its stages bind them. */
function WorkerCameras({ thread }: { thread: RenderThread }) {
  const cameras = useEditorCameras();
  useEffect(() => {
    if (cameras) thread.followCameras(cameras);
  }, [thread, cameras]);
  return null;
}

/** The speed readout reads the freelook of the worker's 3D stage, and its toggle writes the camera. */
function WorkerFreelook({ thread }: { thread: RenderThread }) {
  const register = useRegisterFreelook();
  const camera = useEditorCameras()?.slot('Camera3D').node ?? null;
  const [state] = useState(() => createExternalStore<FreelookState | null>(null));
  useEffect(() => thread.onFreelook(state.set), [thread, state]);
  const hasFreelook = useSyncExternalStore(state.subscribe, () => state.get() !== null);
  useEffect(() => {
    if (!register || !camera || !hasFreelook) return undefined;
    const control: FreelookControl = {
      toggle: () => void camera.set('freelook', !state.get()?.isToggled).catch(warnOfCameraFailure),
      getState: () => state.get()!,
      subscribe: state.subscribe,
    };
    return register(control);
  }, [register, camera, state, hasFreelook]);
  return null;
}
