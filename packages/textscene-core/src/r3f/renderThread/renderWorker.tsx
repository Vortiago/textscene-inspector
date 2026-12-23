import { lazy, Suspense, useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import * as THREE from 'three';
import {
  _roots,
  addAfterEffect,
  createRoot,
  events,
  extend,
  flushSync,
  invalidate,
  useThree,
  type ReconcilerRoot,
} from '@react-three/fiber';
import { openScene, type Scene } from '../../scene/openScene.js';
import { applySceneCommand } from '../../scene/sceneCommands.js';
import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import { CANVAS_RENDERER_PROPS } from '../canvasRenderer/canvasRendererProps.js';
import { stageDprOf, stageGlOf, useStageCanvas } from '../viewStage/viewStage.js';
import { setLogAdapter, setLogFilter } from '@textscene/utils/logger';
import { DEFAULT_QUALITY, withQuality } from '@textscene/utils/viewShow';
import { TscnSceneProvider } from '../TscnSceneProvider.js';
import { ViewScope } from '../ViewScope.js';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext.js';
import { createViewStatusStore, type ViewStatusStore } from '../viewStatus/viewStatus.js';
import { EditorCanvasContents, editorCanvasCamera } from '../editorView/EditorStages.js';
import { FreelookProvider, useFreelookState } from '../editorView/FreelookContext.js';
import { createEditorCameras } from '../editorView/editorCamera/editorCameras.js';
import { EditorCamerasProvider } from '../editorView/editorCamera/EditorCamerasContext.js';
import { StageElementProvider } from '../hooks/useStageElement.js';
import { workerTransport } from './animationTransportRelay.js';
import {
  ProvidedAnimationTransport,
  type AnimationTransport,
} from '../contexts/AnimationTransportContext.js';
import type { ExternalStore } from '@textscene/utils/externalStore';
import { relayEditorCameras } from './editorCameraRelay.js';
import { serveFrameRecording } from './frameRecorderRelay.js';
import { decodeImagesOnPage } from '../../resources/formats/image/pageImageDecoder.js';
import { drawSvgGlyphsOnPage } from '../controls/native/text/svg/browserSvgPicture.js';
import { servePageEnvironment } from '../../utils/pageEnvironment.js';
import { rootFrameWaits } from './rootFrameWaits.js';
import { createStageElement, type StageElement } from './stageElement.js';
import { createWorld2D, WorkerWorld2D, type World2D } from './WorkerWorld2D.js';
import { serveCapture } from './captureRelay.js';
import { PathSelection } from './PathSelection.js';
import { serveWorkerPlayback } from './playbackRelay.js';
import { createPortChannel, type MessageEndpoint, type WorkerChannel } from './portChannel.js';
import { workerMessageCounter } from './messageCounter.js';
import { pacePageFrames, type AnimationFrames } from './pageFramePacing.js';
import { remoteProvider } from './remoteProvider.js';
import { drawnStatusReport } from './drawnStatusReport.js';
import { shownFence } from './shownFence.js';
import { assertLoadedCamera } from '../viewCamera.js';
import { serveWorkerJobRecording } from './jobRecordingRelay.js';
import { pageLogAdapter } from './logRelay.js';
import { webglFence } from '../tiledUpload/webglFence.js';
import type { GpuFence } from '../tiledUpload/gpuPacer.js';
import type { RenderProtocol, StageMount, StageSize, WorkerViewOptions } from './renderThreadMessages.js';

// Lazy as on the page, so the page and the worker share the chunk the page loads on demand.
const GameCanvasContents = lazy(() =>
  import('../gameView/GameView.js').then((module) => ({ default: module.GameCanvasContents }))
);

export interface RenderWorkerOptions {
  /** As the page's provider resolves a declared path: a synchronous call cannot cross threads. */
  resolveDeclaredPath?: ResourceProvider['resolveDeclaredPath'];
}

/** What the worker draws now. Written only by the `mount` and `dispose` messages. */
interface MountedStage {
  view: number;
  root: ReconcilerRoot<OffscreenCanvas>;
  store: ViewStatusStore;
  stopReporting: () => void;
  drawn: ReturnType<typeof drawnStatusReport>;
  mode: StageMount['mode'];
  options: WorkerViewOptions;
  input: StageElement;
  /** One object for the stage's life: R3F builds a new camera when its options change. */
  camera: ReturnType<typeof editorCanvasCamera>;
  world2D: World2D;
}

/** How often a held settled report asks whether the page shows its frame: about twice a frame. */
const FENCE_POLL_MS = 8;

/** Runs `task` once, after the next frame R3F draws. */
function afterFrame(task: () => void): void {
  const stop = addAfterEffect(() => {
    stop();
    task();
  });
}

function frameWaitsOn(canvas: OffscreenCanvas) {
  const loopOf = () => {
    const state = _roots.get(canvas)?.store.getState();
    return state && { frameloop: state.frameloop, frames: state.internal.frames };
  };
  return rootFrameWaits(loopOf, afterFrame, invalidate);
}

/** R3F and three call the scope's `requestAnimationFrame`, so pacing the scope's paces every frame. */
function followPageFrames(
  scope: Partial<AnimationFrames>,
  channel: WorkerChannel<RenderProtocol>
): AnimationFrames | null {
  if (!scope.requestAnimationFrame || !scope.cancelAnimationFrame) return null;
  const own: AnimationFrames = {
    requestAnimationFrame: scope.requestAnimationFrame.bind(scope),
    cancelAnimationFrame: scope.cancelAnimationFrame.bind(scope),
  };
  const paced = pacePageFrames(own, () => channel.send('askFrame', null));
  channel.on('pageFrame', paced.pageFrame);
  scope.requestAnimationFrame = paced.requestAnimationFrame;
  scope.cancelAnimationFrame = paced.cancelAnimationFrame;
  return own;
}

/** A fence after the canvas's commands, or a passed one where its context is gone. */
function fenceOn(canvas: OffscreenCanvas): GpuFence {
  const gl = canvas.getContext('webgl2');
  return gl ? webglFence(gl) : { isDone: () => true, dispose: () => {} };
}

/**
 * Sends each line the worker's logger logs to the page, in place of any log adapter or filter the worker set.
 * @canonical A render worker's side of the page's channel
 */
export function serveRenderWorker(
  endpoint: MessageEndpoint & Partial<AnimationFrames>,
  { resolveDeclaredPath }: RenderWorkerOptions = {}
) {
  extend(THREE as never);
  const channel = createPortChannel<RenderProtocol['worker'], RenderProtocol['page']>(
    endpoint,
    workerMessageCounter(() => countChange())
  );
  setLogAdapter(pageLogAdapter(channel));
  // The filter that the relay module sets on import is the page's, and this bundle imports it too.
  setLogFilter(null);
  const ownFrames = followPageFrames(endpoint, channel);
  const afterShownFrame = ownFrames && ((task: () => void) => void ownFrames.requestAnimationFrame(task));
  const cameras = relayEditorCameras(channel, createEditorCameras());
  // The page counts no pointer input, which moves this camera, so its pose tells of the change.
  cameras.slot('Camera3D').node.observe(() => stage?.store.viewChanged());
  const transport = workerTransport(channel);
  serveFrameRecording(channel);
  decodeImagesOnPage((url, scale) => channel.request('decodeImage', [url, scale]));
  drawSvgGlyphsOnPage((xml, box, placement) => channel.request('drawSvgGlyph', [xml, box, placement]));
  let scene: Scene | null = null;
  let stopFileChanges = () => {};
  let stage: MountedStage | null = null;
  let applied = 0;
  /** Each command waits on the one before, so a scene's writes land in the page's order. */
  let applying: Promise<void> = Promise.resolve();
  /** Replaced by each new scene or text, which ends the wait of a write to a node the old one seats. */
  let commandsOfText = new AbortController();
  function newText(): AbortSignal {
    commandsOfText.abort(new Error('expected a node of the old text, got a new text'));
    commandsOfText = new AbortController();
    return commandsOfText.signal;
  }
  const jobs = serveWorkerJobRecording(channel, (task) => {
    if (task) applying = applying.then(task);
    return applying;
  });

  function report(): void {
    jobs.report();
    if (!stage) return;
    const { view, store, drawn } = stage;
    drawn.report({ view, commands: applied, status: store.status(), isConverging: store.isConverging() });
  }

  channel.on('environment', (environment) => servePageEnvironment(environment));
  channel.on('scene', ({ rootScenePath, reach }) => {
    newText();
    scene?.dispose();
    stopFileChanges();
    const remote = remoteProvider(channel, reach, resolveDeclaredPath);
    stopFileChanges = remote.stop;
    scene = openScene({ source: null, rootScenePath, provider: remote.provider });
    jobs.sceneOpened(scene);
    // At once, as the page commits a new scene before its text: a first text that fails then keeps the view.
    flushSync(render);
  });

  channel.on('command', (command) => {
    const target = scene;
    const stopped = command.kind === 'source' ? newText() : commandsOfText.signal;
    applying = applying.then(async () => {
      if (target) await applySceneCommand(target, command, stopped);
    });
  });

  /** Counts a change the page counted, after the writes queued before it, so the page settles once drawn. */
  function countChange(): void {
    applying = applying.then(markApplied);
  }

  function markApplied(): void {
    applied++;
    stage?.store.viewChanged();
    report();
  }

  channel.on('mount', (mount) => {
    unmountStage();
    const store = createViewStatusStore();
    const root = createRoot(mount.canvas);
    stage = {
      view: mount.view,
      root,
      store,
      stopReporting: store.subscribe(report),
      drawn: drawnStatusReport({
        send: (status) => channel.send('status', status),
        fence: () => shownFence(fenceOn(mount.canvas), afterShownFrame),
        ...frameWaitsOn(mount.canvas),
        later: (task) => setTimeout(task, FENCE_POLL_MS),
      }),
      mode: mount.mode,
      options: mount.options,
      input: createStageElement((request) => channel.send('stageRequest', request)),
      camera: editorCanvasCamera(),
      world2D: createWorld2D(),
    };
    resize(mount.size);
    render();
    report();
  });

  channel.on('options', (options) => {
    if (stage) {
      stage.options = options;
      // At once: an input that follows reads them, as the page's does, such as an F after a hover.
      flushSync(render);
    }
  });

  channel.on('resize', (size) => resize(size));

  channel.on('input', (input) => stage?.input.dispatch(input));

  channel.on('view2D', (view) => stage?.world2D.view.set(view));
  channel.serve('rectOf2D', (path) => mounted().world2D.stage2D.rectOf.read(path));
  channel.serve('cameraView2D', (path) => mounted().world2D.stage2D.cameraViewOf.read(path));
  channel.serve('selectAt2D', (click) => mounted().world2D.stage2D.selectAt.read(click));
  channel.serve('assertCamera', (path) => assertLoadedCamera(openedScene(), path));

  channel.on('dispose', () => {
    unmountStage();
    cameras.end(new Error('expected a view, got one the page disposed'));
    decodeImagesOnPage(null);
    drawSvgGlyphsOnPage(null);
    newText();
    scene?.dispose();
    scene = null;
    channel.close();
  });

  serveCapture(channel, () => mounted().store.captureImage());
  serveWorkerPlayback(channel, () => ({ scene, applied: applying }));

  function openedScene(): Scene {
    if (!scene) throw new Error('expected an opened scene, got none');
    return scene;
  }

  function mounted(): MountedStage {
    if (!stage) throw new Error('expected a mounted stage, got none');
    return stage;
  }

  function resize({ width, height, devicePixelRatio }: StageSize): void {
    if (!stage) return;
    // A worker has no `devicePixelRatio`: the page's stands in for it, as `usePreviewDpr` reads it.
    (globalThis as { devicePixelRatio?: number }).devicePixelRatio = devicePixelRatio;
    stage.input.resize(width, height);
    stage.root
      .configure({
        ...CANVAS_RENDERER_PROPS,
        // R3F's default `dpr` reads `window`, which a worker lacks, and would draw at 1 on every resize.
        ...canvasOptionsOf(stage),
        size: { width, height, top: 0, left: 0 },
      })
      // A worker with no WebGL2 context, for one: the page then draws the view itself.
      .catch((error: unknown) => channel.send('failure', String(error)));
  }

  function render(): void {
    // The page's stage mounts in a layout effect, before the effect that sends its scene.
    if (!stage || !scene) return;
    const { root, store, mode, options, input } = stage;
    root.render(
      <EditorCamerasProvider cameras={cameras}>
        <PageTransport transport={transport}>
          <StageElementProvider element={input.element}>
            <TscnSceneProvider scene={scene}>
              <PathSelection
                scene={scene}
                path={options.selected}
                onSelect={
                  options.hasOnSelect ? (node) => channel.send('select', node?.path ?? null) : undefined
                }
              >
                <ViewStatusProvider store={store}>
                  <ViewScope
                    visible={options.visible}
                    show={options.show}
                    quality={options.quality}
                    mode={mode}
                  >
                    <LoopFollower mode={mode} />
                    {contentsOf(stage, channel)}
                  </ViewScope>
                </ViewStatusProvider>
              </PathSelection>
            </TscnSceneProvider>
          </StageElementProvider>
        </PageTransport>
      </EditorCamerasProvider>
    );
  }

  function unmountStage(): void {
    if (!stage) return;
    stage.stopReporting();
    stage.drawn.dispose();
    stage.root.unmount();
    stage = null;
  }
}

/** The page's transport drives the view's players, where the page has one. */
function PageTransport({
  transport,
  children,
}: {
  transport: ExternalStore<AnimationTransport | null>;
  children: ReactNode;
}) {
  const shown = useSyncExternalStore(transport.subscribe, transport.get);
  return shown ? (
    <ProvidedAnimationTransport transport={shown}>{children}</ProvidedAnimationTransport>
  ) : (
    children
  );
}

/** The view stage's settings, with the camera and events this root holds for its mode. */
function canvasOptionsOf({ mode, options, camera, world2D, input }: MountedStage) {
  const stage = { gl: stageGlOf(mode), dpr: stageDprOf(mode, withQuality(DEFAULT_QUALITY, options.quality)) };
  if (mode === '3D') return { ...stage, camera, events: eventsOn(input.element) };
  if (mode === '2D') return { ...stage, camera: world2D.camera };
  return stage;
}

/** The page names the outlined node by its path, as a handle of this worker's scene cannot cross. */
function contentsOf(
  { mode, options, world2D }: MountedStage,
  channel: WorkerChannel<RenderProtocol>
): ReactNode {
  if (mode === 'in-game')
    return (
      <Suspense fallback={null}>
        <GameCanvasContents />
      </Suspense>
    );
  if (mode === '2D') return <WorkerWorld2D world={world2D} channel={channel} />;
  return (
    <FreelookProvider>
      <FreelookRelay channel={channel} />
      <EditorCanvasContents camera={options.camera} />
    </FreelookProvider>
  );
}

/** The speed readout on the page shows the freelook of the worker's 3D stage. */
function FreelookRelay({ channel }: { channel: WorkerChannel<RenderProtocol> }) {
  const state = useFreelookState();
  useEffect(() => channel.send('freelook', state), [channel, state]);
  return null;
}

/** R3F's pointer events, heard on the stage's stand-in where the page's input arrives. */
function eventsOn(element: HTMLElement) {
  return (store: Parameters<typeof events>[0]): ReturnType<typeof events> => {
    const pointerEvents = events(store);
    return { ...pointerEvents, connect: () => pointerEvents.connect?.(element) };
  };
}

/** The root follows the view's visibility and pixel ratio, as a stage's `<Canvas>` props do. */
function LoopFollower({ mode }: { mode: StageMount['mode'] }) {
  const { frameloop, dpr } = useStageCanvas(mode);
  const { setFrameloop, setDpr } = useThree();
  useLayoutEffect(() => setFrameloop(frameloop), [frameloop, setFrameloop]);
  useLayoutEffect(() => setDpr(dpr), [dpr, setDpr]);
  return null;
}
