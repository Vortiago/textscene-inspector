import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import type { Scene } from '../../scene/openScene.js';
import type { TscnCanvasProps } from '../TscnCanvas.js';
import { ViewRef } from '../ViewRef.js';
import { StageRoot } from '../StageRoot.js';
import { ViewShowProvider } from '../viewShow/ViewShowContext.js';
import { EditorCamerasScope, useEditorCameras } from '../editorView/editorCamera/EditorCamerasContext.js';
import { FreelookProvider, useRegisterFreelook } from '../editorView/FreelookContext.js';
import { FreelookSpeedReadout } from '../editorView/FreelookSpeedReadout/FreelookSpeedReadout.js';
import type { FreelookControl, FreelookState } from '../editorView/freelook.js';
import { useViewFocus } from '../editorView/viewFocus.js';
import { createExternalStore } from '@textscene/utils/externalStore';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { answerStageRequest, forwardStageInput } from './forwardStageInput.js';
import { StatusChangeReporter } from '../viewStatus/StatusChangeReporter.js';
import { ViewStatusSourceProvider } from '../viewStatus/ViewStatusContext.js';
import type { ViewportMode } from '../viewportMode.js';
import { createRenderThread, type RenderThread, type RenderWorkerHandle } from './renderThread.js';
import type { StageSize, WorkerViewOptions } from './renderThreadMessages.js';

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
  const options = useMemo<WorkerViewOptions>(
    () => ({
      visible,
      camera,
      show,
      quality,
      selected: selected === undefined ? undefined : (selected?.path ?? null),
      // The In-game mode takes no pointer, and the 2D mode picks no node yet.
      hasOnSelect: mode === '3D' && !!onSelect,
    }),
    [visible, camera, show, quality, selected, mode, onSelect]
  );
  if (!thread) return <StageRoot className={className}>{null}</StageRoot>;
  return (
    <ViewStatusSourceProvider source={thread.status}>
      <ViewShowProvider show={show} quality={quality}>
        <EditorCamerasScope>
          <WorkerCameras thread={thread} />
          <StageRoot className={className}>
            <FreelookProvider>
              <TransferredCanvas
                key={`${started!.id}:${mode}`}
                thread={thread}
                mode={mode}
                options={options}
              />
              {mode === '3D' && <WorkerFreelook thread={thread} />}
              {mode === '3D' && <FreelookSpeedReadout />}
            </FreelookProvider>
          </StageRoot>
          {ref && <ViewRef viewRef={ref} mode={mode} camera={camera} scene={scene} />}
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
    const started = createRenderThread(start.current());
    started.onFailure((reason) => latestFailure.current(reason));
    setThread({ thread: started, id: ++lastThreadId });
    return () => started.dispose();
  }, []);
  return thread;
}

/** A click in the worker's stage names a node by path, which the page's own scene resolves. */
function useSelectionFrom(
  thread: RenderThread | null,
  scene: Scene,
  onSelect: ((node: NodeHandle | null) => void) | null | undefined
) {
  const latest = useRef({ scene, onSelect });
  useLayoutEffect(() => {
    latest.current = { scene, onSelect };
  }, [scene, onSelect]);
  useEffect(
    () =>
      thread?.onSelect((path) => {
        const { scene: current, onSelect: select } = latest.current;
        select?.(path === null ? null : current.getNodeOrNull(path));
      }),
    [thread]
  );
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

/** A canvas transfers once, so each stage and each worker gets an element of its own. */
function TransferredCanvas({
  thread,
  mode,
  options,
}: {
  thread: RenderThread;
  mode: ViewportMode;
  options: WorkerViewOptions;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const isMounted = useRef(false);
  const latestOptions = useRef(options);
  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    // A StrictMode remount runs this again on the element it already transferred.
    if (!isMounted.current) thread.mountStage(canvas, mode, latestOptions.current, sizeOf(canvas));
    isMounted.current = true;
    const observer = new ResizeObserver(() => thread.resize(sizeOf(canvas)));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [thread, mode]);
  useEffect(() => {
    if (latestOptions.current === options) return;
    latestOptions.current = options;
    thread.update(options);
  }, [thread, options]);
  useStageInput(thread, mode === '3D' ? canvas : null);
  return (
    // R3F's own frame around its canvas, whose clip hides the canvas's focus ring.
    <div style={CANVAS_FRAME_STYLE}>
      <canvas
        ref={(element) => {
          canvasRef.current = element;
          setCanvas(element);
        }}
        data-render-thread=""
        style={{ display: 'block', width: '100%', height: '100%' }}
      />
    </div>
  );
}

const CANVAS_FRAME_STYLE = {
  position: 'relative',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
} as const;

/** The page hears the stage's input and takes its browser defaults, and the worker's stand-in gets the rest. */
function useStageInput(thread: RenderThread, canvas: HTMLCanvasElement | null): void {
  useViewFocus(canvas);
  useEffect(() => {
    if (!canvas) return undefined;
    thread.onStageRequest((request) => answerStageRequest(canvas, request));
    return forwardStageInput(canvas, thread.input, {
      isFreelookAvailable: () => thread.status.status().freelook?.isAvailable ?? false,
    });
  }, [thread, canvas]);
}

function sizeOf(canvas: HTMLCanvasElement): StageSize {
  const { width, height } = canvas.getBoundingClientRect();
  return { width, height, devicePixelRatio: globalThis.devicePixelRatio || 1 };
}
