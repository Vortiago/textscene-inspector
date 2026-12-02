import { describe, expect, it } from 'vitest';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { openScene, TscnCanvas, type ResourceProvider } from '@textscene/renderer';
import { MAIN, sceneReading } from './MissingResourcesPanel.testkit';
import { useMissingRowCount } from './resourceRows';

const ICON = 'res://icon.png';

/** Answers no icon on the first request, never answers its reload, and announces a change on demand. */
function missingThenPending(): ResourceProvider & { changed(path: string): void } {
  let iconRequests = 0;
  const watchers = new Set<(path: string) => void>();
  const loadResource = (path: string): Promise<null> =>
    path === ICON && iconRequests++ > 0 ? new Promise(() => {}) : Promise.resolve(null);
  return {
    loadResource,
    watch(listener) {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    changed: (path) => watchers.forEach((listener) => listener(path)),
  };
}

describe('useMissingRowCount', () => {
  it('keeps counting a missing file while it loads again, as the Resources tab keeps its row', async () => {
    const provider = missingThenPending();
    const scene = openScene({ source: sceneReading([ICON]), provider, rootScenePath: MAIN });
    // Only a mounted view watches the provider.
    render(<TscnCanvas scene={scene} mode="2D" />);
    const { result } = renderHook(() => useMissingRowCount(scene));
    await waitFor(() => expect(result.current).toBe(1));
    act(() => provider.changed(ICON));
    await waitFor(() => expect(scene.files().map((file) => file.state)).toEqual(['loading']));
    expect(result.current).toBe(1);
  });
});
