import { useSyncExternalStore } from 'react';
import { WORKER_FRAME_STATUS_TESTID } from './workerFrameTestId.js';

interface WorkerFrameStatusProps {
  subscribe(listener: () => void): () => void;
  isDrawn(): boolean;
}

/** A capture reads a transferred canvas from the screen, so it waits until the worker drew the change. */
export function WorkerFrameStatus({ subscribe, isDrawn }: WorkerFrameStatusProps) {
  const isDrawing = !useSyncExternalStore(subscribe, isDrawn);
  return isDrawing ? <span data-testid={WORKER_FRAME_STATUS_TESTID} hidden /> : null;
}
