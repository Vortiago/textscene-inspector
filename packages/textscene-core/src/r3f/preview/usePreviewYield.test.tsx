import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { usePreviewYield } from './usePreviewYield';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { openScene } from '../../scene/openScene';
import * as editorPreviewYield from '../../godot/project/editorPreviewYield';
import '../sceneLiveTree.js';

const SOURCE = `[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n`;

async function renderWhileUnanswered(previewEnvironment: boolean) {
  vi.spyOn(editorPreviewYield, 'previewYieldOf').mockReturnValue(new Promise(() => {}));
  const scene = openScene({ source: SOURCE, provider: { loadResource: async () => null } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TscnSceneProvider scene={scene}>
      <ViewShowProvider show={{ previewSun: true, previewEnvironment }}>{children}</ViewShowProvider>
    </TscnSceneProvider>
  );
  const { result } = renderHook(() => usePreviewYield(), { wrapper });
  await act(async () => {});
  return result.current;
}

afterEach(() => vi.restoreAllMocks());

describe('usePreviewYield before the scene answers', () => {
  it('holds the sky while its toggle is on', async () => {
    expect(await renderWhileUnanswered(true)).toBeNull();
  });

  it('turns both previews off while the sky toggle is off, so the fallback sky loads', async () => {
    expect(await renderWhileUnanswered(false)).toEqual({ sun: false, environment: false });
  });
});
