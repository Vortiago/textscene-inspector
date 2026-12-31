import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SubViewportClearMode, SubViewportUpdateMode } from '../../godot/scene/viewport';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { withProject } from '../testing/ProjectFixture';
import { finishedRender } from './renderGate.testkit';
import { useViewportRenderState } from './useGatedViewport';

/** A ONCE pass that has drawn before `renderer`'s project settings land, and after they have. */
async function settledPass(renderer: string) {
  const { result } = renderHook(
    () => ({
      state: useViewportRenderState('Root/Window', SubViewportUpdateMode.ONCE),
      settings: useProjectSettings().settings,
    }),
    { wrapper: withProject(`[rendering]\n\nrenderer/rendering_method="${renderer}"\n`) }
  );
  expect(result.current.settings).toBeNull();
  finishedRender(result.current.state, SubViewportClearMode.ONCE);
  await waitFor(() => expect(result.current.settings).not.toBeNull());
  return result.current.state;
}

describe('a spent viewport pass whose project settings land', () => {
  it('draws and clears again under another renderer, whose target is new', async () => {
    const state = await settledPass('gl_compatibility');
    expect(state.hasRendered).toBe(false);
    expect(finishedRender(state, SubViewportClearMode.ONCE).clears).toBe(true);
  });

  it('stays spent under the same renderer (edge case)', async () => {
    const state = await settledPass('forward_plus');
    expect(state.hasRendered).toBe(true);
  });
});
