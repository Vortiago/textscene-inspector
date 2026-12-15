import { useSyncExternalStore } from 'react';
import type { ViewStatusSource } from '../viewStatus/viewStatus.js';
import { WORKER_FRAME_STATUS_TESTID } from './workerFrameTestId.js';

/** A capture reads a transferred canvas from the screen, so it waits until the worker drew the change. */
export function WorkerFrameStatus({ status }: { status: ViewStatusSource }) {
  const isDrawing = useSyncExternalStore(status.subscribe, () => status.status().settled === null);
  return isDrawing ? <span data-testid={WORKER_FRAME_STATUS_TESTID} hidden /> : null;
}
