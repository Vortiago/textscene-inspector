import { createExternalStore } from '@textscene/utils/externalStore';
import type { RgbaImage } from '../../utils/encodePng.js';
import {
  EMPTY_VIEW_STATUS,
  type LiveScene,
  type ViewSettled,
  type ViewStatus,
  type ViewStatusSource,
} from '../viewStatus/viewStatus.js';

export interface WorkerStatusReport {
  /** The view the worker drew, as `viewReplaced` numbered it. */
  view: number;
  /** The scene commands the worker had applied when it took `status`. */
  commands: number;
  status: ViewStatus;
}

export interface RemoteViewStatus {
  source: ViewStatusSource;
  /** The page sent the worker one more scene command. */
  commandSent(): void;
  /** The page moved the view the worker draws: a capture waits for it, and the scene stays settled. */
  viewChangeSent(): void;
  /** Whether the worker has drawn everything the page sent, a moved view included. */
  isDrawn(): boolean;
  /** The page sent the worker `scene`, counted as a command: a wait for that scene settles on it. */
  sceneShown(scene: LiveScene): void;
  /** A new stage or scene replaces the view. Returns its number, which its reports carry. */
  viewReplaced(): number;
  reported(report: WorkerStatusReport): void;
}

/** `capture` reads the worker's settled frame. */
export function createRemoteViewStatus({ capture }: { capture(): Promise<RgbaImage> }): RemoteViewStatus {
  const notices = createExternalStore(0);
  let view = 0;
  let sent = 0;
  /** `sent` as the last scene command left it. */
  let sceneSent = 0;
  let latest: WorkerStatusReport | null = null;
  /** Written only by `sceneShown`. */
  let live: LiveScene | null = null;
  /** Written only by `status`, and cleared by each report: one object while nothing changes. */
  let shown: ViewStatus | null = null;

  const isCurrent = (report: WorkerStatusReport | null): report is WorkerStatusReport =>
    report !== null && report.view === view;
  const isSceneDrawn = () => isCurrent(latest) && latest.commands >= sceneSent;
  const isDrawn = () => isCurrent(latest) && latest.commands === sent && latest.status.settled !== null;
  const settled = (): ViewSettled | null => (isDrawn() ? latest!.status.settled : null);

  function status(): ViewStatus {
    if (!isCurrent(latest)) return EMPTY_VIEW_STATUS;
    shown ??= isSceneDrawn() ? latest.status : { ...latest.status, settled: null };
    return shown;
  }

  function changed(): void {
    shown = null;
    notices.set(notices.get() + 1);
  }

  function whenSettled(signal?: AbortSignal, shown?: () => LiveScene): Promise<ViewSettled> {
    // Read at each notice, so a wait follows a scene the page shows after it began.
    const settledFor = () => (shown === undefined || live === shown() ? settled() : null);
    const now = settledFor();
    if (now) return Promise.resolve(now);
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const stopListening = notices.subscribe(() => {
        const value = settledFor();
        if (!value) return;
        stop();
        resolve(value);
      });
      const abandon = () => {
        stop();
        reject(signal!.reason);
      };
      function stop(): void {
        stopListening();
        signal?.removeEventListener('abort', abandon);
      }
      signal?.addEventListener('abort', abandon, { once: true });
    });
  }

  return {
    source: {
      status,
      subscribe: notices.subscribe,
      whenSettled,
      captureImage: () =>
        settled()
          ? capture()
          : Promise.reject(
              new Error('expected a settled view, got a change the render worker has not drawn')
            ),
    },
    commandSent() {
      sceneSent = ++sent;
      changed();
    },
    viewChangeSent() {
      sent++;
      changed();
    },
    isDrawn,
    sceneShown(scene) {
      live = scene;
      changed();
    },
    viewReplaced() {
      view++;
      changed();
      return view;
    },
    reported(report) {
      if (report.view !== view) return;
      latest = report;
      changed();
    },
  };
}
