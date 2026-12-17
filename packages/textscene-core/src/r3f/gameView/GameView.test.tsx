import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useSyncExternalStore } from 'react';
import { GameCanvasContents } from './GameView';
import { ViewStatusProvider, useViewStatusStore } from '../viewStatus/ViewStatusContext';
import type { ViewSettled } from '../viewStatus/viewStatus';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import { settleLoads } from '../testing/settleLoads';
import '../nodes';

/** Enough frames for work that a frame advances, such as a texture upload, to finish. */
const FRAMES_TO_SETTLE = 10;

const WITH_CAMERA = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Camera3D" type="Camera3D" parent="."]
current = true

[node name="Box" type="CSGBox3D" parent="."]
`;

const EMPTY = '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n';

/** Written by the host each render: the settled value of the view's status now. */
let seen: ViewSettled | null = null;

function Host() {
  const status = useViewStatusStore()!;
  seen = useSyncExternalStore(status.subscribe, status.settled);
  return null;
}

async function mountGame(source: string) {
  seen = null;
  const scene = openScene({ source, provider: { loadResource: async () => null } });
  const renderer = await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <ViewStatusProvider>
        <GameCanvasContents />
        <Host />
      </ViewStatusProvider>
    </TscnSceneProvider>
  );
  await settleLoads();
  await renderer.advanceFrames(FRAMES_TO_SETTLE, 1 / 60);
  return renderer;
}

describe('GameCanvasContents', () => {
  it('draws the scene of its provider and settles with the current camera', async () => {
    const renderer = await mountGame(WITH_CAMERA);

    expect(seen).toEqual({ scriptedNodeCount: 0, hasCurrentCamera: true });
    expect(renderer.scene.children.length).toBeGreaterThan(0);
    await renderer.unmount();
  });

  it('settles with no camera for a scene that holds none', async () => {
    const renderer = await mountGame(EMPTY);

    expect(seen).toMatchObject({ hasCurrentCamera: false });
    await renderer.unmount();
  });
});
