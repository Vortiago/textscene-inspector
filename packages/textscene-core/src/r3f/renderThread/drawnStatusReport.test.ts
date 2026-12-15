import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_STATUS, type ViewSettled, type ViewStatus } from '../viewStatus/viewStatus.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';
import { drawnStatusReport } from './drawnStatusReport.js';

const reportOf = (status: ViewStatus): WorkerStatusReport => ({ view: 1, commands: 0, status });
const UNSETTLED = reportOf(EMPTY_VIEW_STATUS);
const SETTLED = reportOf({ ...EMPTY_VIEW_STATUS, loading: null, settled: {} as ViewSettled });

function harness() {
  const sent: WorkerStatusReport[] = [];
  const tasks: (() => void)[] = [];
  let isGpuDone = false;
  let fences = 0;
  const report = drawnStatusReport({
    send: (status) => sent.push(status),
    fence: () => {
      fences++;
      return { isDone: () => isGpuDone, dispose: () => {} };
    },
    afterNextFrame: (task) => tasks.push(task),
    later: (task) => tasks.push(task),
  });
  const runTasks = () => tasks.splice(0).forEach((task) => task());
  return { sent, report, runTasks, finishGpu: () => (isGpuDone = true), fences: () => fences };
}

describe('drawnStatusReport', () => {
  it('sends a report that has not settled at once', () => {
    const { sent, report } = harness();

    report(UNSETTLED);

    expect(sent).toEqual([UNSETTLED]);
  });

  it('holds a settled status until the GPU has run the frame that settled it', () => {
    const { sent, report, runTasks, finishGpu } = harness();

    report(SETTLED);
    runTasks();
    expect(sent).toEqual([]);

    finishGpu();
    runTasks();
    expect(sent).toEqual([SETTLED]);
  });

  it('sends the latest settled report once, however many arrive before its frame', () => {
    const { sent, report, runTasks, finishGpu, fences } = harness();
    const later = reportOf({ ...SETTLED.status, loadMs: 5 });

    report(SETTLED);
    report(later);
    finishGpu();
    runTasks();

    expect(sent).toEqual([later]);
    expect(fences()).toBe(1);
  });

  it('fences the frame of a report that came while the GPU ran an earlier frame', () => {
    const { sent, report, runTasks, finishGpu, fences } = harness();
    const later = reportOf({ ...SETTLED.status, loadMs: 5 });

    report(SETTLED);
    runTasks();
    report(later);
    finishGpu();
    runTasks();
    expect(sent).toEqual([]);

    runTasks();
    runTasks();
    expect(sent).toEqual([later]);
    expect(fences()).toBe(2);
  });

  it('drops a held settled status when the view leaves it', () => {
    const { sent, report, runTasks, finishGpu } = harness();

    report(SETTLED);
    report(UNSETTLED);
    finishGpu();
    runTasks();

    expect(sent).toEqual([UNSETTLED]);
  });
});
