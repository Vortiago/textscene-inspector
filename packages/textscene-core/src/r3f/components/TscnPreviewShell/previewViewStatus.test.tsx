import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  PreviewViewStatusProvider,
  useHeardScriptedNodeCount,
  useHeardStatus,
  type HeardStatusStore,
} from './previewViewStatus';
import { openScene, type Scene } from '../../../scene/openScene';
import type { ViewStatus } from '../../viewStatus/viewStatus';

const PENDING: ViewStatus = {
  settled: null,
  pending: { resources: 0, textures: 0, fonts: 0, modules: 0 },
  frame: null,
  undrawn: [],
  isSoftwareRendering: true,
  freelook: null,
};
const SETTLED: ViewStatus = { ...PENDING, settled: { scriptedNodeCount: 0, hasCurrentCamera: true } };

function heardStatus() {
  return renderHook(() => useHeardStatus()).result.current;
}

describe('the status the shell hears', () => {
  it('counts a round each time a settled view turns pending', () => {
    const heard = heardStatus();
    heard.onStatusChange(SETTLED);
    heard.onStatusChange(PENDING);
    heard.onStatusChange(SETTLED);
    heard.onStatusChange(PENDING);
    expect(heard.get().round).toBe(2);
  });

  it('forgets the status of a crashed view, so no chip shows its last report, and keeps the round', () => {
    const heard = heardStatus();
    heard.onStatusChange(SETTLED);
    heard.onStatusChange(PENDING);
    heard.forget();
    expect(heard.get()).toEqual({ status: null, round: 1 });
  });
});

const settledWith = (scriptedNodeCount: number): ViewStatus => ({
  ...PENDING,
  settled: { scriptedNodeCount, hasCurrentCamera: true },
});

const sceneOf = () => openScene({ source: '', provider: { loadResource: async () => null } });

function heardCount(heard: HeardStatusStore, scene: Scene) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PreviewViewStatusProvider value={heard}>{children}</PreviewViewStatusProvider>
  );
  return renderHook((at: Scene) => useHeardScriptedNodeCount(at), { wrapper, initialProps: scene });
}

describe('the scripted node count the shell hears', () => {
  it('holds the last settled count while the view settles again', () => {
    const heard = heardStatus();
    const { result } = heardCount(heard, sceneOf());
    act(() => heard.onStatusChange(settledWith(2)));
    act(() => heard.onStatusChange(PENDING));
    expect(result.current).toBe(2);
  });

  it('drops the count once the view is forgotten', () => {
    const heard = heardStatus();
    const { result } = heardCount(heard, sceneOf());
    act(() => heard.onStatusChange(settledWith(2)));
    act(() => heard.forget());
    expect(result.current).toBe(0);
  });

  it('holds no count of another scene', () => {
    const heard = heardStatus();
    const { result, rerender } = heardCount(heard, sceneOf());
    act(() => heard.onStatusChange(settledWith(2)));
    act(() => heard.onStatusChange(PENDING));
    rerender(sceneOf());
    expect(result.current).toBe(0);
  });
});
