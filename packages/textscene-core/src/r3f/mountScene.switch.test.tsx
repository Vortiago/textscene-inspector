import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './sceneLiveTree.js';
import { mountScene } from './mountScene';
import { openScene } from '../scene/openScene';
import type { ResourceProvider } from '../resources/ResourceProvider';

const drawn = vi.hoisted(() => ({ props: [] as { camera?: string | null; selected?: unknown }[] }));

vi.mock('./TscnCanvas', () => ({
  TscnCanvas: (props: { camera?: string | null; selected?: unknown }) => {
    drawn.props.push(props);
    return null;
  },
}));

const NO_FILES: ResourceProvider = { loadResource: async () => null };
const FIRST =
  '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n\n[node name="Eye" type="Camera3D" parent="."]\n';
const NEXT =
  '[gd_scene format=3]\n\n[node name="Level" type="Node3D"]\n\n[node name="Eye" type="Camera3D" parent="."]\n';

const lastDrawn = () => drawn.props.at(-1)!;

afterEach(() => {
  drawn.props.length = 0;
  document.body.replaceChildren();
});

describe('View.update with a scene', () => {
  it('drops the camera of the old scene unless the call gives one', async () => {
    const first = openScene({ source: FIRST, provider: NO_FILES });
    const view = await act(async () => mountScene(document.createElement('div'), first, { camera: 'Eye' }));

    await act(async () => view.update({ scene: openScene({ source: NEXT, provider: NO_FILES }) }));

    expect(lastDrawn().camera).toBeNull();
    view.dispose();
  });

  it('keeps the camera the switching call gives', async () => {
    const first = openScene({ source: FIRST, provider: NO_FILES });
    const view = await act(async () => mountScene(document.createElement('div'), first, { camera: 'Eye' }));

    await act(async () =>
      view.update({ scene: openScene({ source: NEXT, provider: NO_FILES }), camera: 'Eye' })
    );

    expect(lastDrawn().camera).toBe('Eye');
    view.dispose();
  });

  it('drops the selected node of the old scene unless the call gives one', async () => {
    const first = openScene({ source: FIRST, provider: NO_FILES });
    const view = await act(async () =>
      mountScene(document.createElement('div'), first, { selected: first.getNode('Eye') })
    );

    await act(async () => view.update({ scene: openScene({ source: NEXT, provider: NO_FILES }) }));

    expect(lastDrawn().selected).toBeNull();
    view.dispose();
  });

  it('leaves the selection to the view where the host never set one', async () => {
    const first = openScene({ source: FIRST, provider: NO_FILES });
    const view = await act(async () => mountScene(document.createElement('div'), first));

    await act(async () => view.update({ scene: openScene({ source: NEXT, provider: NO_FILES }) }));

    expect(lastDrawn().selected).toBeUndefined();
    view.dispose();
  });
});
