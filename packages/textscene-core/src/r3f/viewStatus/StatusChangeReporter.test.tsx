import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusChangeReporter } from './StatusChangeReporter';
import { projectBootSplash } from '../../parser/projectBootSplash';
import { createRemoteViewStatus } from '../renderThread/remoteViewStatus';
import { ViewStatusProvider, ViewStatusSourceProvider } from './ViewStatusContext';
import { createViewStatusStore, type ViewStatus } from './viewStatus';
import { frameOf, sceneAt } from './drawnFrame.testkit';

function reported() {
  const store = createViewStatusStore();
  const reports: ViewStatus[] = [];
  render(
    <ViewStatusProvider store={store}>
      <StatusChangeReporter onStatusChange={(status) => reports.push(status)} />
    </ViewStatusProvider>
  );
  reports.length = 0;
  return { store, reports };
}

function remoteReports() {
  const worker = createViewStatusStore();
  const page = createRemoteViewStatus({ capture: worker.captureImage });
  const view = page.viewReplaced();
  const reports: ViewStatus[] = [];
  render(
    <ViewStatusSourceProvider source={page.source}>
      <StatusChangeReporter onStatusChange={(status) => reports.push(status)} />
    </ViewStatusSourceProvider>
  );
  const send = (status = worker.status()) => {
    const report = { view, commands: 0, status, isConverging: worker.isConverging() };
    act(() => page.reported(structuredClone(report)));
  };
  return { worker, page: page.source, send, reports };
}

describe('<StatusChangeReporter>', () => {
  it('tells of the 3D canvas’s freelook turning on, as Shift+F does', () => {
    const { store, reports } = reported();

    act(() => store.freelookChanged({ isToggled: true, isAvailable: true }));

    expect(reports.map((status) => status.freelook)).toEqual([{ isToggled: true, isAvailable: true }]);
  });

  it('tells the host when fewer frames remain in the first draw', () => {
    const { store, reports } = reported();
    store.attach(sceneAt(() => 1));
    const frame = { ...frameOf(1), isAwaitingProbes: true, framesToConverge: 4 };
    act(() => {
      store.frameDrawn(frame);
      store.frameDrawn(frame);
      store.frameDrawn({ ...frame, framesToConverge: 3 });
    });

    expect(reports.map((status) => status.loading?.framesToConverge)).toEqual([4, 3]);
  });

  it('tells the host when the splash changes on its own during a load', () => {
    const { store, reports } = reported();
    store.attach(sceneAt(() => 1));
    const splash = { ...projectBootSplash(null), image: 'res://start.png' };
    act(() => {
      store.splashChanged(splash);
      store.splashChanged(structuredClone(splash));
      store.splashChanged(null);
    });
    expect(reports.map((status) => status.loading?.splash)).toEqual([splash, null]);
  });

  it('keeps new worker statistics available without reporting a change to the scene', () => {
    const { worker, page, send, reports } = remoteReports();
    worker.attach(sceneAt(() => 1));
    worker.freelookChanged({ isToggled: true, isAvailable: true });
    const end = worker.reportUndrawn('Main', { meshType: 'TextMesh' });
    worker.frameDrawn(frameOf(1));
    send();
    expect(reports).toHaveLength(1);
    expect(reports[0]!.undrawn).toHaveLength(1);
    worker.frameMeasured({
      fps: 50,
      frameMs: 20,
      cpuMs: 3,
      drawCallsPerFrame: 8,
      objectsPerFrame: 5,
      primitivesPerFrame: 120,
      programs: 4,
    });
    send();
    expect(page.status().frame?.fps).toBe(50);
    expect(reports).toHaveLength(1);
    end();
    send();
    expect(reports.map((status) => status.undrawn.length)).toEqual([1, 0]);
  });

  it('reports a change to the settled facts on its own', () => {
    const { worker, send, reports } = remoteReports();
    worker.attach(sceneAt(() => 1));
    const frame = frameOf(1);
    for (const hasCurrentCamera of [true, true, false]) {
      worker.frameDrawn({ ...frame, facts: { ...frame.facts, hasCurrentCamera } });
      send();
    }
    expect(reports.map((status) => status.settled?.hasCurrentCamera)).toEqual([true, false]);
  });

  it('reports changes to the loading state and the measured load time from the worker', () => {
    const { worker, send, reports } = remoteReports();
    const status = worker.status();
    send();
    send({ ...status, loading: null });
    send({ ...status, loading: null, loadMs: 25 });
    expect(reports.map(({ loading, loadMs }) => ({ loading, loadMs }))).toEqual([
      { loading: null, loadMs: null },
      { loading: null, loadMs: 25 },
    ]);
  });

  it('stays quiet for a report of the freelook it last told of', () => {
    const { store, reports } = reported();
    act(() => store.freelookChanged({ isToggled: false, isAvailable: true }));
    const first = store.status();
    reports.length = 0;

    act(() => store.freelookChanged({ isToggled: false, isAvailable: true }));

    expect(store.status()).toBe(first);
    expect(reports).toHaveLength(0);
  });
});
