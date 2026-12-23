import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_STATUS, type ViewSettled, type ViewStatus } from '../viewStatus/viewStatus.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';
import { drawnStatusReport } from './drawnStatusReport.js';

const reportOf = (status: ViewStatus): WorkerStatusReport => ({
  view: 1,
  commands: 0,
  status,
  isConverging: false,
});
const UNSETTLED = reportOf(EMPTY_VIEW_STATUS);
const SETTLED = reportOf({ ...EMPTY_VIEW_STATUS, loading: null, settled: {} as ViewSettled });

function harness() {
  const sent: WorkerStatusReport[] = [];
  const tasks: (() => void)[] = [];
  let isGpuDone = false;
  let fences = 0;
  let framesAsked = 0;
  let disposedFences = 0;
  const { report, dispose } = drawnStatusReport({
    send: (status) => sent.push(status),
    fence: () => {
      fences++;
      return { isDone: () => isGpuDone, dispose: () => disposedFences++ };
    },
    afterNextFrame: (task) => {
      framesAsked++;
      tasks.push(task);
    },
    afterOwedFrames: (task) => tasks.push(task),
    later: (task) => tasks.push(task),
  });
  const runTasks = () => tasks.splice(0).forEach((task) => task());
  return {
    sent,
    report,
    dispose,
    runTasks,
    pendingTasks: () => tasks.length,
    disposedFences: () => disposedFences,
    finishGpu: () => (isGpuDone = true),
    fences: () => fences,
    framesAsked: () => framesAsked,
  };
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

  it('sends a report that came while the GPU ran its frame, when no command came between', () => {
    const { sent, report, runTasks, finishGpu, fences } = harness();
    const measured = reportOf({ ...SETTLED.status, loadMs: 5 });

    report(SETTLED);
    runTasks();
    report(measured);
    finishGpu();
    runTasks();

    expect(sent).toEqual([measured]);
    expect(fences()).toBe(1);
  });

  it('sends while frame numbers change on every frame the fence waits for', () => {
    const { sent, report, runTasks, finishGpu } = harness();

    report(SETTLED);
    runTasks();
    for (let frame = 1; frame <= 3; frame++) {
      report(reportOf({ ...SETTLED.status, loadMs: frame }));
      runTasks();
    }
    finishGpu();
    runTasks();

    expect(sent).toHaveLength(1);
  });

  it('fences the frame of a report a command came before while the GPU ran an earlier frame', () => {
    const { sent, report, runTasks, finishGpu, fences } = harness();
    const later = { ...SETTLED, commands: 1 };

    report(SETTLED);
    runTasks();
    report(later);
    finishGpu();
    runTasks();
    runTasks();
    runTasks();

    expect(sent.at(-1)).toEqual(later);
    expect(fences()).toBe(2);
  });

  it('fences the frame a view converged on, though no command came after the frame before it', () => {
    const { sent, report, runTasks, finishGpu, fences } = harness();
    const converging = { ...SETTLED, isConverging: true };

    report(converging);
    runTasks();
    report(SETTLED);
    finishGpu();
    runTasks();
    expect(sent).toEqual([converging]);

    runTasks();
    runTasks();
    expect(sent).toEqual([converging, SETTLED]);
    expect(fences()).toBe(2);
  });

  it('sends the drawn report while later commands keep coming', () => {
    const { sent, report, runTasks, finishGpu } = harness();

    report(SETTLED);
    runTasks();
    report({ ...SETTLED, commands: 1 });
    finishGpu();
    runTasks();

    expect(sent).toEqual([SETTLED]);
  });

  it('asks no frame of its own for a report that came behind a drawn one', () => {
    const { report, runTasks, finishGpu, framesAsked } = harness();

    report(SETTLED);
    runTasks();
    report({ ...SETTLED, commands: 1 });
    finishGpu();
    runTasks();
    runTasks();

    expect(framesAsked()).toBe(1);
  });

  it('drops a held settled status when the view leaves it', () => {
    const { sent, report, runTasks, finishGpu } = harness();

    report(SETTLED);
    report(UNSETTLED);
    finishGpu();
    runTasks();

    expect(sent).toEqual([UNSETTLED]);
  });

  it('stops polling the fence of a stage the worker unmounted, and sends nothing after', () => {
    const { sent, report, dispose, runTasks, pendingTasks, disposedFences } = harness();
    report(SETTLED);
    runTasks();

    dispose();
    runTasks();

    expect([sent, pendingTasks(), disposedFences()]).toEqual([[], 0, 1]);
  });
});
