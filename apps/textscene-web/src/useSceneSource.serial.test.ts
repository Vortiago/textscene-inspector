import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSceneSource } from './useSceneSource';
import { UPLOADED_TSCN, VALID_EDIT_TSCN, mockFetchFail } from './useSceneSource.testkit';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The source of an upload, and how far its serial moves through `change`. */
function uploadSource() {
  const { result } = renderHook(() => useSceneSource({ fixtureFile: '', uploadedTscnName: 'up.tscn' }));
  const moved = (change: () => void) => {
    const before = result.current.sceneSerial();
    act(change);
    return result.current.sceneSerial() - before;
  };
  return { result, moved };
}

describe('sceneSerial', () => {
  it('moves with each scene that replaces another, the same text included', () => {
    const { result, moved } = uploadSource();
    expect(moved(() => result.current.replace(UPLOADED_TSCN))).toBe(1);
    expect(moved(() => result.current.replace(UPLOADED_TSCN))).toBe(1);
  });

  it('moves when the render empties', () => {
    const { result, moved } = uploadSource();
    expect(moved(() => result.current.clearRender())).toBe(1);
  });

  it('holds on an edit', () => {
    const { result, moved } = uploadSource();
    expect(moved(() => result.current.onBufferChange(VALID_EDIT_TSCN))).toBe(0);
  });

  it('holds on a failed fetch, which keeps the scene on screen', async () => {
    globalThis.fetch = mockFetchFail();
    const { result } = renderHook(() => useSceneSource({ fixtureFile: 'gone.tscn', uploadedTscnName: null }));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.sceneSerial()).toBe(0);
  });
});
