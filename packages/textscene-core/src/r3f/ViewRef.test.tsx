import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ViewRef, type CanvasView } from './ViewRef';
import { ViewScope } from './ViewScope';
import { openScene } from '../scene/openScene';
import type { ViewportMode } from './viewportMode';

const SCENE = '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n';
const scene = openScene({ source: SCENE, provider: { loadResource: async () => null } });
const assertCamera = async () => {};

function mountView(mode: ViewportMode = '3D') {
  const view = createRef<CanvasView>();
  const utils = render(
    <ViewScope mode={mode}>
      <ViewRef viewRef={view} mode={mode} scene={scene} assertCamera={assertCamera} />
    </ViewScope>
  );
  return { view, ...utils };
}

describe('ViewRef', () => {
  it('hands the ref the status of the view, pending before its first frame', () => {
    const { view } = mountView();

    expect(view.current!.status()).toMatchObject({ settled: null, frame: null });
  });

  it('hands the ref the editor camera of the mode', () => {
    expect(mountView('2D').view.current!.editorCamera?.type).toBe('Camera2D');
  });

  it('hands the ref no editor camera in the in-game mode', () => {
    expect(mountView('in-game').view.current!.editorCamera).toBeNull();
  });

  it('rejects the answers of a view that unmounts before it settles', async () => {
    const { view, unmount } = mountView();
    const answers = view.current!;

    unmount();

    await expect(answers.settled).rejects.toThrow('expected the view to settle before its unmount');
  });

  it('names the missing scope for a ref mounted outside a view', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() =>
      render(<ViewRef viewRef={createRef()} mode="3D" scene={scene} assertCamera={assertCamera} />)
    ).toThrow('expected a TscnCanvas with a view status, got none');
    vi.restoreAllMocks();
  });
});
