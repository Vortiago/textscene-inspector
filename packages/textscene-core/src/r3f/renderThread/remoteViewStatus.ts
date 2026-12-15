/**
 * The page's copy of a render worker's view status. The worker reports how many of the page's
 * scene commands it had applied, so a report from before the latest edit never settles the view.
 */

import { createExternalStore } from '@textscene/utils/externalStore';
import type { RgbaImage } from '../../utils/encodePng.js';
import {
  EMPTY_VIEW_STATUS,
  type ViewSettled,
  type ViewStatus,
  type ViewStatusStore,
} from '../viewStatus/viewStatus.js';

/** What `viewAnswers` and a status listener read of a view, wherever it draws. */
export type ViewStatusSource = Pick<ViewStatusStore, 'status' | 'subscribe' | 'whenSettled' | 'captureImage'>;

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
  /** A new stage or scene replaces the view. Returns its number, which its reports carry. */
  viewReplaced(): number;
  reported(report: WorkerStatusReport): void;
}

/** `capture` reads the worker's settled frame. */
export function createRemoteViewStatus({ capture }: { capture(): Promise<RgbaImage> }): RemoteViewStatus {
  const notices = createExternalStore(0);
  let view = 0;
  let sent = 0;
  let latest: WorkerStatusReport | null = null;
  /** Written only by `status`, and cleared by each report: one object while nothing changes. */
  let shown: ViewStatus | null = null;

  const isCurrent = (report: WorkerStatusReport | null): report is WorkerStatusReport =>
    report !== null && report.view === view;
  const settled = (): ViewSettled | null =>
    isCurrent(latest) && latest.commands === sent ? latest.status.settled : null;

  function status(): ViewStatus {
    if (!isCurrent(latest)) return EMPTY_VIEW_STATUS;
    shown ??= settled() === latest.status.settled ? latest.status : { ...latest.status, settled: null };
    return shown;
  }

  function changed(): void {
    shown = null;
    notices.set(notices.get() + 1);
  }

  function whenSettled(signal?: AbortSignal): Promise<ViewSettled> {
    const now = settled();
    if (now) return Promise.resolve(now);
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const stopListening = notices.subscribe(() => {
        const value = settled();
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
      sent++;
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
