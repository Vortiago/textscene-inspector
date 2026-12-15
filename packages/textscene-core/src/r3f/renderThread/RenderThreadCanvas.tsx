import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import type { Scene } from '../../scene/openScene.js';
import type { TscnCanvasProps } from '../TscnCanvas.js';
import { ViewRef } from '../ViewRef.js';
import { StageRoot } from '../StageRoot.js';
import { ViewShowProvider } from '../viewShow/ViewShowContext.js';
import { EditorCamerasScope } from '../editorView/editorCamera/EditorCamerasContext.js';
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
          <StageRoot className={className}>
            <TransferredCanvas key={`${started!.id}:${mode}`} thread={thread} mode={mode} options={options} />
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
  return (
    <canvas
      ref={canvasRef}
      data-render-thread=""
      style={{ display: 'block', width: '100%', height: '100%' }}
    />
  );
}

function sizeOf(canvas: HTMLCanvasElement): StageSize {
  const { width, height } = canvas.getBoundingClientRect();
  return { width, height, devicePixelRatio: globalThis.devicePixelRatio || 1 };
}
