import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_STATUS, type ViewStatus } from '../viewStatus/viewStatus';
import { createRemoteViewStatus } from './remoteViewStatus';

const FACTS = { scriptedNodeCount: 0, hasCurrentCamera: true };
const settledStatus: ViewStatus = { ...EMPTY_VIEW_STATUS, settled: FACTS, loading: null, loadMs: 120 };
const IMAGE = { width: 1, height: 1, data: new Uint8Array(4) };

const liveScene = () => ({ revision: () => 0, subscribe: () => () => {} });

function remote() {
  return createRemoteViewStatus({ capture: async () => IMAGE });
}

describe('createRemoteViewStatus', () => {
  it('reports nothing before the worker reports', () => {
    expect(remote().source.status()).toBe(EMPTY_VIEW_STATUS);
  });

  it('settles on a report that has applied every command the page sent', () => {
    const status = remote();
    const view = status.viewReplaced();
    status.commandSent();
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    expect(status.source.status().settled).toEqual(FACTS);
  });

  it('keeps pending when the worker settled before the latest command', () => {
    const status = remote();
    const view = status.viewReplaced();
    status.commandSent();
    status.commandSent();
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    expect(status.source.status().settled).toBeNull();
  });

  it('hides the previous frame estimate until the worker draws an edit', () => {
    const remoteView = remote();
    const view = remoteView.viewReplaced();
    const report = (commands: number, framesToConverge: number) => {
      const status = { ...EMPTY_VIEW_STATUS, loading: { splash: null, framesToConverge } };
      remoteView.reported({ view, commands, status, isConverging: false });
    };
    report(0, 7);
    const first = remoteView.source.status();
    expect(first.loading?.framesToConverge).toBe(7);
    remoteView.commandSent();
    expect(remoteView.source.status().loading).toEqual({ splash: null });
    report(0, 6);
    expect(remoteView.source.status().loading).toEqual({ splash: null });
    report(1, 4);
    expect(remoteView.source.status().loading?.framesToConverge).toBe(4);
    expect(first.loading?.framesToConverge).toBe(7);
  });

  it('ignores a late report of a replaced view', () => {
    const status = remote();
    const old = status.viewReplaced();
    status.viewReplaced();
    status.reported({ view: old, commands: 0, status: settledStatus, isConverging: false });
    expect(status.source.status()).toBe(EMPTY_VIEW_STATUS);
  });

  it('resolves a wait once a report settles every command', async () => {
    const status = remote();
    const view = status.viewReplaced();
    status.commandSent();
    const settled = status.source.whenSettled();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('waits on a scene the page shows the worker after the wait began, past a report of the old one', async () => {
    const status = remote();
    const view = status.viewReplaced();
    const [old, shown] = [liveScene(), liveScene()];
    status.commandSent();
    status.sceneShown(old);
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    let isSettled = false;
    const settled = status.source.whenSettled(undefined, () => shown).then(() => (isSettled = true));

    status.commandSent();
    status.sceneShown(shown);
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    await Promise.resolve();
    expect(isSettled).toBe(false);

    status.reported({ view, commands: 2, status: settledStatus, isConverging: false });
    await settled;
  });

  it('rejects a wait once its signal aborts', async () => {
    const status = remote();
    const ending = new AbortController();
    const settled = status.source.whenSettled(ending.signal);
    ending.abort(new Error('expected the view to settle before its dispose'));
    await expect(settled).rejects.toThrow('expected the view to settle before its dispose');
  });

  it('refuses a capture before the view settles', async () => {
    const status = remote();
    status.viewReplaced();
    await expect(status.source.captureImage()).rejects.toThrow(
      'expected a settled view, got a change the render worker has not drawn'
    );
  });

  it('captures through the worker once the view settles', async () => {
    const status = remote();
    const view = status.viewReplaced();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    await expect(status.source.captureImage()).resolves.toBe(IMAGE);
  });

  it('stays settled while only the view moves, as the scene has nothing left to load', () => {
    const status = remote();
    const view = status.viewReplaced();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    status.viewChangeSent();
    expect(status.source.status().settled).toEqual(FACTS);
  });

  it('counts a moved view undrawn until the worker reports it', () => {
    const status = remote();
    const view = status.viewReplaced();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    status.viewChangeSent();
    expect(status.isPictureFinal()).toBe(false);
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    expect(status.isPictureFinal()).toBe(true);
  });

  it('counts no picture final while the worker converges, though the view is settled', () => {
    const status = remote();
    const view = status.viewReplaced();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: true });
    expect(status.source.status().settled).toEqual(FACTS);
    expect(status.isPictureFinal()).toBe(false);
  });

  it('refuses a capture of a moved view the worker has not drawn', async () => {
    const status = remote();
    const view = status.viewReplaced();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    status.viewChangeSent();
    await expect(status.source.captureImage()).rejects.toThrow('the render worker has not drawn');
  });

  it('resolves a settled wait once the worker drew the moved view', async () => {
    const status = remote();
    const view = status.viewReplaced();
    status.viewChangeSent();
    const settled = status.source.whenSettled();
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    status.reported({ view, commands: 1, status: settledStatus, isConverging: false });
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('tells each subscriber of a new report', () => {
    const status = remote();
    const view = status.viewReplaced();
    let heard = 0;
    status.source.subscribe(() => heard++);
    status.reported({ view, commands: 0, status: settledStatus, isConverging: false });
    expect(heard).toBe(1);
  });
});
