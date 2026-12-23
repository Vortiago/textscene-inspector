import type { AnimationTransport } from '../contexts/AnimationTransportContext.js';
import { servePageTransport } from './animationTransportRelay.js';
import type { Scene } from '../../scene/openScene.js';
import { watchSceneCommands } from '../../scene/sceneCommands.js';
import { servePageJobRecording } from './jobRecordingRelay.js';
import type { ViewportMode } from '../viewportMode.js';
import { createPortChannel } from './portChannel.js';
import { pageMessageCounter } from './messageCounter.js';
import { servePageFrames } from './pageFramePacing.js';
import { providerReach, serveProvider } from './remoteProvider.js';
import { createRemoteViewStatus, type RemoteViewStatus } from './remoteViewStatus.js';
import type {
  RenderProtocol,
  StageInput,
  StageRequest,
  StageSize,
  WorkerViewOptions,
} from './renderThreadMessages.js';
import type { EditorCameras } from '../editorView/editorCamera/editorCameras.js';
import type { FreelookState } from '../editorView/freelook.js';
import { mirrorWorkerPlayback } from './playbackRelay.js';
import { followWorkerCameras } from './editorCameraRelay.js';
import { recordWorkerFrames } from './frameRecorderRelay.js';
import { logWorkerLines } from './logWorkerLines.js';
import { decodeOnPage } from '../../resources/formats/image/pageImageDecoder.js';
import { browserSvgDraw } from '../controls/native/text/svg/browserSvgPicture.js';
import { pageEnvironment } from '../../utils/pageEnvironment.js';
import type { StageView } from '../world2D/stageView.js';
import type { World2DReads } from '../editorView/Canvas2DStage/FocusSelection2D.js';
import type { SelectionMarker2D } from '../editorView/Canvas2DStage/selectionMarker2D.js';
import type { ProjectViewportSize } from '../../parser/projectSettingsParser.js';

/** The part of a `Worker` the page uses. */
export interface RenderWorkerHandle {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  terminate(): void;
}

export interface RenderThread {
  status: RemoteViewStatus['source'];
  isPictureFinal: RemoteViewStatus['isPictureFinal'];
  /** Opens `scene` in the worker, replacing the one before, and sends it each command the page makes. */
  showScene(scene: Scene): void;
  /** Transfers `canvas`, so it can never draw on the page's thread again, and draws `mode` on it. */
  mountStage(
    canvas: HTMLCanvasElement,
    mode: ViewportMode,
    options: WorkerViewOptions,
    size: StageSize
  ): void;
  update(options: WorkerViewOptions): void;
  resize(size: StageSize): void;
  /** The path a click in the worker's stage picked, or null for a click on nothing. */
  onSelect(listener: (path: string | null) => void): () => void;
  input(input: StageInput): void;
  /** What the worker's stand-in asks of the stage's canvas. */
  onStageRequest(listener: (request: StageRequest) => void): () => void;
  /** Binds the page's editor cameras to the worker's while its stages bind them. */
  followCameras(cameras: EditorCameras): void;
  /** The freelook of the worker's 3D stage, or null once it has none. */
  onFreelook(listener: (state: FreelookState | null) => void): () => void;
  /** The 2D world's view, which the page's chrome pans and zooms. */
  showView2D(view: StageView): void;
  /** Each 2D view the worker drew, which the page's chrome shows so the two move together. */
  onDrawnView2D(listener: (view: StageView) => void): () => void;
  /** Each marker the worker's 2D world draws for the selection, or null for none. */
  onSelectionMarker2D(listener: (marker: SelectionMarker2D | null) => void): () => void;
  /** The project's viewport size, as the worker's 2D world resolves it. */
  onViewportSize2D(listener: (size: ProjectViewportSize) => void): () => void;
  /** Where the worker's 2D world places each node, for the page's focus keys. */
  reads2D: World2DReads;
  /** The page's animation transport, which drives the worker's players, or null with none. */
  showTransport(transport: AnimationTransport | null): void;
  /** Rejects unless the worker's scene has a Camera3D at `path`: the page's copy loads no instance. */
  assertCamera(path: string): Promise<void>;
  /** The worker failed: the page draws the view itself from then on. */
  onFailure(listener: (reason: string) => void): void;
  dispose(): void;
}

export function createRenderThread(worker: RenderWorkerHandle): RenderThread {
  const remote = createRemoteViewStatus({ capture: () => channel.request('capture', []) });
  const channel = createPortChannel<RenderProtocol['page'], RenderProtocol['worker']>(
    worker,
    pageMessageCounter(remote)
  );
  let stopServing = () => {};
  let stopCommands = () => {};
  let stopFollowing = () => {};
  let stopMirroring = () => {};
  let failed = (reason: string): void => void reason;
  channel.send('environment', { ...pageEnvironment(), timeOrigin: performance.timeOrigin });
  const stopRecording = recordWorkerFrames(channel);
  logWorkerLines(channel);
  const pageFrames = servePageFrames(globalThis, () => channel.send('pageFrame', null));
  channel.on('askFrame', pageFrames.ask);
  const transport = servePageTransport(channel);
  const jobs = servePageJobRecording(channel);
  channel.on('status', (report) => remote.reported(report));
  channel.serve('decodeImage', decodeOnPage, (pixels) => [pixels.data.buffer as ArrayBuffer]);
  const svgDraw = browserSvgDraw();
  channel.serve(
    'drawSvgGlyph',
    async (xml, box, placement) => (await svgDraw?.(xml, box, placement)) ?? null,
    (texels) => (texels ? [texels.buffer as ArrayBuffer] : [])
  );
  worker.addEventListener('error', (event) => {
    // The page handles it: the browser reports no uncaught error for it then.
    event.preventDefault();
    failed(`the render worker failed: ${event.message}`);
  });
  channel.on('failure', (reason) => failed(`the render worker failed: ${reason}`));

  let sentSize: StageSize | null = null;

  return {
    status: remote.source,
    isPictureFinal: remote.isPictureFinal,
    showScene(scene) {
      stopCommands();
      stopServing();
      stopMirroring();
      channel.send('scene', { rootScenePath: scene.rootScenePath, reach: providerReach(scene.provider) });
      remote.sceneShown(scene);
      jobs.show(scene);
      stopServing = serveProvider(channel, scene.provider);
      stopCommands = watchSceneCommands(scene, (command) => channel.send('command', command));
      stopMirroring = mirrorWorkerPlayback(channel, scene);
    },
    mountStage(canvas, mode, options, size) {
      const view = remote.viewReplaced();
      let offscreen: OffscreenCanvas;
      try {
        offscreen = canvas.transferControlToOffscreen();
      } catch (error) {
        failed(`the page could not transfer the canvas: ${String(error)}`);
        return;
      }
      sentSize = size;
      channel.send('mount', { view, canvas: offscreen, mode, options, size }, [offscreen]);
    },
    update: (options) => channel.send('options', options),
    resize(size) {
      // A ResizeObserver's first notice repeats the size the mount sent.
      if (sentSize && isSameSize(sentSize, size)) return;
      sentSize = size;
      channel.send('resize', size);
    },
    onSelect: (listener) => channel.on('select', listener),
    input: (input) => channel.send('input', input),
    onStageRequest: (listener) => channel.on('stageRequest', listener),
    followCameras(cameras) {
      stopFollowing();
      stopFollowing = followWorkerCameras(channel, cameras);
    },
    onFreelook: (listener) => channel.on('freelook', listener),
    showView2D: (view) => channel.send('view2D', view),
    showTransport: (shown) => transport.show(shown),
    assertCamera: (path) => channel.request('assertCamera', [path]),
    onDrawnView2D: (listener) => channel.on('drawnView2D', listener),
    onViewportSize2D: (listener) => channel.on('viewportSize2D', listener),
    onSelectionMarker2D: (listener) => channel.on('selectionMarker2D', listener),
    reads2D: {
      rectOf: (livePath) => channel.request('rectOf2D', [livePath]),
      cameraViewOf: (livePath) => channel.request('cameraView2D', [livePath]),
      selectAt: (click) => channel.request('selectAt2D', [click]),
    },
    onFailure(listener) {
      failed = listener;
    },
    dispose() {
      stopRecording();
      jobs.dispose();
      transport.dispose();
      stopFollowing();
      pageFrames.stop();
      stopCommands();
      stopServing();
      stopMirroring();
      channel.send('dispose', null);
      channel.close();
      worker.terminate();
    },
  };
}

const isSameSize = (a: StageSize, b: StageSize) =>
  a.width === b.width && a.height === b.height && a.devicePixelRatio === b.devicePixelRatio;
