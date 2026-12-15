import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_STATUS, type ViewStatus } from '../viewStatus/viewStatus';
import { createRemoteViewStatus } from './remoteViewStatus';
import { WorkerFrameStatus } from './WorkerFrameStatus';
import { WORKER_FRAME_STATUS_TESTID } from './workerFrameTestId';

const settledStatus: ViewStatus = {
  ...EMPTY_VIEW_STATUS,
  settled: { scriptedNodeCount: 0, hasCurrentCamera: true },
  loading: null,
};

function remote() {
  return createRemoteViewStatus({ capture: async () => ({ width: 1, height: 1, data: new Uint8Array(4) }) });
}

describe('WorkerFrameStatus', () => {
  it('marks the view while the worker has not drawn what the page sent', () => {
    const status = remote();
    render(<WorkerFrameStatus subscribe={status.source.subscribe} isViewDrawn={status.isDrawn} />);
    expect(screen.queryByTestId(WORKER_FRAME_STATUS_TESTID)).not.toBeNull();
  });

  it('removes the mark once the worker reports the drawn frame settled', () => {
    const status = remote();
    render(<WorkerFrameStatus subscribe={status.source.subscribe} isViewDrawn={status.isDrawn} />);
    act(() => status.reported({ view: status.viewReplaced(), commands: 0, status: settledStatus }));
    expect(screen.queryByTestId(WORKER_FRAME_STATUS_TESTID)).toBeNull();
  });

  it('marks the view while the worker has not drawn a view the page moved', () => {
    const status = remote();
    render(<WorkerFrameStatus subscribe={status.source.subscribe} isViewDrawn={status.isDrawn} />);
    act(() => status.reported({ view: status.viewReplaced(), commands: 0, status: settledStatus }));
    act(() => status.viewChangeSent());
    expect(screen.queryByTestId(WORKER_FRAME_STATUS_TESTID)).not.toBeNull();
  });
});
