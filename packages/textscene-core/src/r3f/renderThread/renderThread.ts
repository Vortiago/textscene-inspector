/**
 * The page half of a view drawn by a render worker: it serves the worker the scene's files and
 * commands, transfers each stage's canvas, and keeps the page's copy of the view's status.
 */

import type { Scene } from '../../scene/openScene.js';
import { watchSceneCommands } from '../../scene/sceneCommands.js';
import type { RgbaImage } from '../../utils/encodePng.js';
import type { ViewportMode } from '../viewportMode.js';
import { createPortChannel } from './portChannel.js';
import { providerReach, serveProvider } from './remoteProvider.js';
import {
  createRemoteViewStatus,
  type RemoteViewStatus,
  type WorkerStatusReport,
} from './remoteViewStatus.js';
import type { StageSize, WorkerViewOptions } from './renderThreadMessages.js';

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
  onSelect(listener: (path: string | null) => void): void;
  /** The worker failed: the page draws the view itself from then on. */
  onFailure(listener: (reason: string) => void): void;
  dispose(): void;
}

export function createRenderThread(worker: RenderWorkerHandle): RenderThread {
  const channel = createPortChannel(worker);
  const remote = createRemoteViewStatus({ capture: () => channel.request<RgbaImage>('capture', []) });
  let stopServing = () => {};
  let stopCommands = () => {};
  let failed = (reason: string): void => void reason;
  channel.on('status', (report: WorkerStatusReport) => remote.reported(report));
  worker.addEventListener('error', (event) => failed(`the render worker failed: ${event.message}`));

  return {
    status: remote.source,
    showScene(scene) {
      stopCommands();
      stopServing();
      channel.send('scene', { rootScenePath: scene.rootScenePath, reach: providerReach(scene.provider) });
      stopServing = serveProvider(channel, scene.provider);
      stopCommands = watchSceneCommands(scene, (command) => {
        remote.commandSent();
        channel.send('command', command);
      });
    },
    mountStage(canvas, mode, options, size) {
      const view = remote.viewReplaced();
      const offscreen = canvas.transferControlToOffscreen();
      channel.send('mount', { view, canvas: offscreen, mode, options, size }, [offscreen]);
    },
    update: (options) => channel.send('options', options),
    resize: (size) => channel.send('resize', size),
    onSelect: (listener) => channel.on('select', listener),
    onFailure(listener) {
      failed = listener;
    },
    dispose() {
      stopCommands();
      stopServing();
      channel.send('dispose', null);
      channel.close();
      worker.terminate();
    },
  };
}
