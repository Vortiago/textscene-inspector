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

function MeasuredPanel() {
  const store = useViewStatusStore();
  const stats = useSyncExternalStore(
    store?.subscribe ?? subscribeToNothing,
    () => store?.status().frame ?? null
  );
  return <PerformancePanel stats={stats} controls={<RunSender record={recordRun} />} />;
}
