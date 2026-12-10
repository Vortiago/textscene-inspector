import { useSyncExternalStore } from 'react';
import { useViewShow } from '../viewShow/ViewShowContext.js';
import { useViewStatusStore } from '../viewStatus/ViewStatusContext.js';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import { PerformancePanel } from './PerformancePanel.js';
import { RunSender } from './runIssue/RunSender.js';
import { recordRun } from './runIssue/recordRun.js';

export function PerformanceOverlay() {
  return useViewShow().performance ? <MeasuredPanel /> : null;
}

// One element: React skips it on each window, where a new one would write the button's handler again.
const RUN_SENDER = <RunSender record={recordRun} />;

function MeasuredPanel() {
  const store = useViewStatusStore();
  const subscribe = store?.subscribe ?? subscribeToNothing;
  const stats = useSyncExternalStore(subscribe, () => store?.status().frame ?? null);
  const loadMs = useSyncExternalStore(subscribe, () => store?.status().loadMs ?? null);
  return <PerformancePanel stats={stats} loadMs={loadMs} controls={RUN_SENDER} />;
}
