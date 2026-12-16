import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_STATUS, type ViewStatus } from '../viewStatus/viewStatus';
import { markBusyWhileDrawing } from './markBusyWhileDrawing';
import { createRemoteViewStatus } from './remoteViewStatus';

const settledStatus: ViewStatus = {
  ...EMPTY_VIEW_STATUS,
  settled: { scriptedNodeCount: 0, hasCurrentCamera: true },
  loading: null,
};

function marked() {
  const status = createRemoteViewStatus({
    capture: async () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
  });
  const canvas = document.createElement('canvas');
  const unmark = markBusyWhileDrawing(canvas, { status: status.source, isDrawn: status.isDrawn });
  return { status, canvas, unmark };
}

describe('markBusyWhileDrawing', () => {
  it('marks the canvas busy while the worker has not drawn what the page sent', () => {
    expect(marked().canvas.getAttribute('aria-busy')).toBe('true');
  });

  it('clears the mark once the worker reports the drawn frame settled', () => {
    const { status, canvas } = marked();
    status.reported({ view: status.viewReplaced(), commands: 0, status: settledStatus });
    expect(canvas.getAttribute('aria-busy')).toBe('false');
  });

  it('marks the canvas again while the worker has not drawn a view the page moved', () => {
    const { status, canvas } = marked();
    status.reported({ view: status.viewReplaced(), commands: 0, status: settledStatus });
    status.viewChangeSent();
    expect(canvas.getAttribute('aria-busy')).toBe('true');
  });

  it('stops following the status once unmarked', () => {
    const { status, canvas, unmark } = marked();
    unmark();
    status.reported({ view: status.viewReplaced(), commands: 0, status: settledStatus });
    expect(canvas.getAttribute('aria-busy')).toBe('true');
  });
});
