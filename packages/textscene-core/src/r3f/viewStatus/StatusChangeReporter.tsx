import { useEffect, useRef } from 'react';
import { sameData } from '../../utils/sameData.js';
import { useViewStatusSource } from './ViewStatusContext.js';
import { EMPTY_VIEW_STATUS, type ViewStatus } from './viewStatus.js';
import { isSamePendingWork } from '../sceneWork.js';

/** Calls `onStatusChange` on each change, so a host hears a load that starts and ends in one task. */
export function StatusChangeReporter({ onStatusChange }: { onStatusChange: (status: ViewStatus) => void }) {
  const store = useViewStatusSource();
  const latest = useRef(onStatusChange);
  latest.current = onStatusChange;
  useEffect(() => {
    if (!store) return undefined;
    let heard = EMPTY_VIEW_STATUS;
    const check = () => {
      const now = store.status();
      if (!changesBeyondFrame(heard, now)) return;
      heard = now;
      tell(latest.current, now);
    };
    const stopListening = store.subscribe(check);
    check();
    return stopListening;
  }, [store]);
  return null;
}

// The store calls this inside a frame or an effect, so a host's throw surfaces in a microtask of its own.
function tell(onStatusChange: (status: ViewStatus) => void, status: ViewStatus): void {
  try {
    onStatusChange(status);
  } catch (error) {
    queueMicrotask(() => {
      throw error;
    });
  }
}

// A worker copies every field when it sends new frame numbers. Only a change in value matters.
function changesBeyondFrame(heard: ViewStatus, now: ViewStatus): boolean {
  return (
    heard.loadMs !== now.loadMs ||
    heard.isSoftwareRendering !== now.isSoftwareRendering ||
    !isSamePendingWork(heard.pending, now.pending) ||
    !sameData(heard.loading, now.loading) ||
    !sameData(heard.settled, now.settled) ||
    !sameData(heard.freelook, now.freelook) ||
    !sameData(heard.undrawn, now.undrawn)
  );
}
