import { Suspense, useSyncExternalStore } from 'react';
import { useViewShow } from '../viewShow/ViewShowContext.js';
import { useViewStatusSource } from '../viewStatus/ViewStatusContext.js';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import { PerformancePanel, lazyPerformanceSection } from './PerformancePanel.js';

const RunSender = lazyPerformanceSection('Record run', () =>
  import('./runIssue/RunSender.js').then((m) => m.RunSender)
);

export function PerformanceOverlay() {
  return useViewShow().performance ? <MeasuredPanel /> : null;
}

// One element: React skips it on each window, where a new one would write the button's handler again.
const RUN_SENDER = (
  <Suspense fallback={null}>
    <RunSender />
  </Suspense>
);

function MeasuredPanel() {
  const store = useViewStatusSource();
  const subscribe = store?.subscribe ?? subscribeToNothing;
  const stats = useSyncExternalStore(subscribe, () => store?.status().frame ?? null);
  const loadMs = useSyncExternalStore(subscribe, () => store?.status().loadMs ?? null);
  return <PerformancePanel stats={stats} loadMs={loadMs} controls={RUN_SENDER} />;
}
