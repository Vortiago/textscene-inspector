import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import '#core/r3f/sceneLiveTree';
import { openScene } from '#core/scene/openScene';
import { resourcePipelineOf } from '#core/r3f/sceneResourcePipeline';
import type { ResourceProvider } from '#core/resources/ResourceProvider';
import { MAIN, sceneReading } from './MissingResourcesPanel.testkit';
import { useMissingRowCount } from './resourceRows';

const ICON = 'res://icon.png';

/** Answers nothing for the icon's first request, and never answers its reload. */
function missingThenPending(): ResourceProvider {
  let iconRequests = 0;
  const loadResource = (path: string): Promise<null> =>
    path === ICON && iconRequests++ > 0 ? new Promise(() => {}) : Promise.resolve(null);
  return { loadResource };
}

describe('useMissingRowCount', () => {
  it('keeps counting a missing file while it loads again, as the Resources tab keeps its row', async () => {
    const scene = openScene({
      source: sceneReading([ICON]),
      provider: missingThenPending(),
      rootScenePath: MAIN,
    });
    const { result } = renderHook(() => useMissingRowCount(scene));
    await waitFor(() => expect(result.current).toBe(1));
    act(() => resourcePipelineOf(scene).loader.provideFile(ICON));
    await waitFor(() => expect(scene.files().map((file) => file.state)).toEqual(['loading']));
    expect(result.current).toBe(1);
  });
});
