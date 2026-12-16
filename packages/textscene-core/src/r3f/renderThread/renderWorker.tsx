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
import * as logger from '@textscene/utils/logger';
import { openScene, type Scene } from '../../scene/openScene.js';
import { applySceneCommand, type SceneCommand } from '../../scene/sceneCommands.js';
import type { NodeHandle } from '../../scene/nodeHandle.js';
import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import { CANVAS_RENDERER_GL, CANVAS_RENDERER_PROPS } from '../canvasRenderer/canvasRendererProps.js';
import { usePreviewFrameloop } from '../contexts/PreviewVisibilityContext.js';
import { deviceDpr, previewDprOf, useViewQuality } from '../viewShow/ViewShowContext.js';
import { DEFAULT_QUALITY, withQuality, type ViewQuality } from '@textscene/utils/viewShow';
import { TscnSceneProvider } from '../TscnSceneProvider.js';
import { HostSelection } from '../hostSelection/HostSelection.js';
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
import { servePageEnvironment, type PageEnvironment } from '../../utils/pageEnvironment.js';
import type { ImagePixels } from '../../resources/formats/image/imagePixels.js';
import { createStageElement, type StageElement } from './stageElement.js';
import { createWorld2D, WorkerWorld2D, type World2D } from './WorkerWorld2D.js';
import type { StageView } from '../world2D/stageView.js';
import { createPortChannel, type MessageEndpoint, type PortChannel } from './portChannel.js';
import { pacePageFrames, type AnimationFrames } from './pageFramePacing.js';
import { remoteProvider } from './remoteProvider.js';
import { drawnStatusReport } from './drawnStatusReport.js';
import { shownFence } from './shownFence.js';
import { serveWorkerJobRecording } from './jobRecordingRelay.js';
import { webglFence } from '../tiledUpload/webglFence.js';
import type { GpuFence } from '../tiledUpload/gpuPacer.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';
import type {
  StageInput,
  StageMount,
  StageSize,
  WorkerViewOptions,
  WorkerSceneOpen,
} from './renderThreadMessages.js';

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
  canvas: OffscreenCanvas;
  root: ReconcilerRoot<OffscreenCanvas>;
  store: ViewStatusStore;
  stopReporting: () => void;
  send: (report: WorkerStatusReport) => void;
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

function afterNextFrame(task: () => void): void {
  afterFrame(task);
  invalidate();
}

/** Waits only for a frame R3F already owes, as a demand loop draws none unasked. */
function afterOwedFrames(canvas: OffscreenCanvas, task: () => void): void {
  const state = _roots.get(canvas)?.store.getState();
  if (state?.frameloop === 'demand' && state.internal.frames === 0) return task();
  afterFrame(task);
}

/** R3F and three call the scope's `requestAnimationFrame`, so pacing the scope's paces every frame. */
function followPageFrames(scope: Partial<AnimationFrames>, channel: PortChannel): AnimationFrames | null {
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

export function serveRenderWorker(
  endpoint: MessageEndpoint & Partial<AnimationFrames>,
  { resolveDeclaredPath }: RenderWorkerOptions = {}
) {
  extend(THREE as never);
  const channel = createPortChannel(endpoint);
  const ownFrames = followPageFrames(endpoint, channel);
  const afterShownFrame = ownFrames && ((task: () => void) => void ownFrames.requestAnimationFrame(task));
  const cameras = relayEditorCameras(channel, createEditorCameras(), () => countChange());
  const transport = workerTransport(channel, () => countChange());
  serveFrameRecording(channel);
  decodeImagesOnPage((url, scale) => channel.request<ImagePixels>('decodeImage', [url, scale]));
  drawSvgGlyphsOnPage((xml, box, placement) => channel.request('drawSvgGlyph', [xml, box, placement]));
  let scene: Scene | null = null;
  let stage: MountedStage | null = null;
  let applied = 0;
  /** Each command waits on the one before, so a scene's writes land in the page's order. */
  let applying: Promise<void> = Promise.resolve();
  const jobs = serveWorkerJobRecording(channel, (task) => {
    applying = applying.then(task);
  });

  function report(): void {
    jobs.report();
    if (!stage) return;
    stage.send({ view: stage.view, commands: applied, status: stage.store.status() });
  }

  channel.on('environment', (environment: PageEnvironment) => servePageEnvironment(environment));
  channel.on('scene', ({ rootScenePath, reach }: WorkerSceneOpen) => {
    scene?.dispose();
    scene = openScene({
      source: null,
      rootScenePath,
      provider: remoteProvider(channel, reach, resolveDeclaredPath, countChange),
    });
    jobs.sceneOpened(scene);
    // At once, as the page commits a new scene before its text: a first text that fails then keeps the view.
    flushSync(render);
  });

  channel.on('command', (command: SceneCommand) => {
    const target = scene;
    applying = applying.then(async () => {
      if (target) await applySceneCommand(target, command);
      markApplied();
    });
  });

  /** Counts a file or view change in the page's order, so the page settles once the worker drew it. */
  function countChange(): void {
    applying = applying.then(markApplied);
  }

  function markApplied(): void {
    applied++;
    report();
  }

  channel.on('mount', (mount: StageMount) => {
    unmountStage();
    const store = createViewStatusStore();
    const root = createRoot(mount.canvas);
    stage = {
      view: mount.view,
      canvas: mount.canvas,
      root,
      store,
      stopReporting: store.subscribe(report),
      send: drawnStatusReport({
        send: (status) => channel.send('status', status),
        fence: () => shownFence(fenceOn(mount.canvas), afterShownFrame),
        afterNextFrame,
        afterOwedFrames: (task) => afterOwedFrames(mount.canvas, task),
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

  channel.on('options', (options: WorkerViewOptions) => {
    if (stage) {
      stage.options = options;
      // At once: an input that follows reads them, as the page's does, such as an F after a hover.
      flushSync(render);
    }
    countChange();
  });

  channel.on('resize', (size: StageSize) => {
    resize(size);
    countChange();
  });

  channel.on('input', (input: StageInput) => stage?.input.dispatch(input));

  channel.on('view2D', (view: StageView) => {
    stage?.world2D.view.set(view);
    countChange();
  });
  channel.serve('rectOf2D', (path: string) => mounted().world2D.stage2D.rectOf.read(path));
  channel.serve('cameraView2D', (path: string) => mounted().world2D.stage2D.cameraViewOf.read(path));

  channel.on('dispose', () => {
    unmountStage();
    cameras.end(new Error('expected a view, got one the page disposed'));
    decodeImagesOnPage(null);
    drawSvgGlyphsOnPage(null);
    scene?.dispose();
    scene = null;
    channel.close();
  });

  channel.serve(
    'capture',
    () => mounted().store.captureImage(),
    (image) => [(image as { data: Uint8Array }).data.buffer as ArrayBuffer]
  );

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
        ...canvasOptionsOf(stage),
        size: { width, height, top: 0, left: 0 },
        // R3F's default reads `window`, which a worker lacks, and would draw at 1 on every resize.
        dpr: stageDprOf(stage),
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
              <HostSelection
                selected={selectedHandle(scene, options.selected)}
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
              </HostSelection>
            </TscnSceneProvider>
          </StageElementProvider>
        </PageTransport>
      </EditorCamerasProvider>
    );
  }

  function unmountStage(): void {
    if (!stage) return;
    stage.stopReporting();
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

/** The pixel ratio the stage's `<Canvas>` draws at on the page. */
function stageDprOf({ mode, options }: MountedStage): number {
  return dprOf(mode, withQuality(DEFAULT_QUALITY, options.quality));
}

/** The preview's ratio at the view's quality; the game view takes R3F's default, the device's in [1, 2]. */
function dprOf(mode: StageMount['mode'], quality: ViewQuality): number {
  return mode === 'in-game' ? deviceDpr() : previewDprOf(quality);
}

/** As each mode's `<Canvas>` props: the 2D world draws over the chrome, and only 3D takes a pointer. */
function canvasOptionsOf({ mode, camera, world2D, input }: MountedStage) {
  if (mode === '3D') return { gl: CANVAS_RENDERER_GL, camera, events: eventsOn(input.element) };
  if (mode === '2D') return { gl: { ...CANVAS_RENDERER_GL, alpha: true }, camera: world2D.camera };
  return { gl: CANVAS_RENDERER_GL };
}

/** The page names the outlined node by its path, as a handle of this worker's scene cannot cross. */
function selectedHandle(scene: Scene, selected: string | null | undefined): NodeHandle | null | undefined {
  if (selected === undefined || selected === null) return selected;
  const handle = scene.getNodeOrNull(selected);
  if (!handle)
    logger.warn(`[renderWorker] the page outlines ${selected}, which this scene does not hold yet`);
  return handle;
}

function contentsOf({ mode, options, world2D }: MountedStage, channel: PortChannel): ReactNode {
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
function FreelookRelay({ channel }: { channel: PortChannel }) {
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
  const frameloop = usePreviewFrameloop();
  const dpr = dprOf(mode, useViewQuality());
  const { setFrameloop, setDpr } = useThree();
  useLayoutEffect(() => setFrameloop(frameloop), [frameloop, setFrameloop]);
  useLayoutEffect(() => setDpr(dpr), [dpr, setDpr]);
  return null;
}
