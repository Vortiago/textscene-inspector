import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusChangeReporter } from './StatusChangeReporter';
import { ViewStatusProvider } from './ViewStatusContext';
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

  it('stays quiet for a report of the freelook it last told of', () => {
    const { store, reports } = reported();
    act(() => store.freelookChanged({ isToggled: false, isAvailable: true }));
    reports.length = 0;

    act(() => store.freelookChanged({ isToggled: false, isAvailable: true }));

    expect(reports).toHaveLength(0);
  });
});
