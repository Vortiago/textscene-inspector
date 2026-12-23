import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useSyncExternalStore } from 'react';
import { GameCanvasContents } from './GameView';
import { ViewStatusProvider, useViewStatusStore } from '../viewStatus/ViewStatusContext';
import type { ViewSettled } from '../viewStatus/viewStatus';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene, type Scene } from '../../scene/openScene';
import { variant } from '../../scene/variant';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { warningsWhile } from '../testing/logWarnings';
import { settleLoads } from '../testing/settleLoads';
import { presentRootTarget } from './presentRootTarget';
import '../nodes';

vi.mock('./presentRootTarget', { spy: true });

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

const NO_FILES: ResourceProvider = { loadResource: async () => null };
const filesOf = (files: Record<string, string>): ResourceProvider => ({
  loadResource: async (path) => files[path] ?? null,
});

const mountGame = (source: string, provider = NO_FILES) => mountGameOf(openScene({ source, provider }));

async function mountGameOf(scene: Scene) {
  seen = null;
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

  it('opens the window that override.cfg sets, as a game does', async () => {
    const files: Record<string, string> = {
      'res://project.godot': '[display]\nwindow/size/viewport_width=400\nwindow/size/viewport_height=300\n',
      'res://override.cfg': '[display]\nwindow/size/viewport_height=200\n',
    };
    const renderer = await mountGame(WITH_CAMERA, filesOf(files));

    const [, , window] = vi.mocked(presentRootTarget).mock.lastCall!;
    expect(window.size).toEqual({ x: 400, y: 200 });
    await renderer.unmount();
  });

  // Godot 4.6.3 names the theme of override.cfg in a game's error and prints (400, 200).
  it('has the scene answer under the settings of the game, and of the project once it ends', async () => {
    const provider = filesOf({
      'res://project.godot':
        '[display]\nwindow/size/viewport_width=400\nwindow/size/viewport_height=300\n[gui]\ntheme/custom="res://project.tres"\n',
      'res://override.cfg':
        '[display]\nwindow/size/viewport_height=200\n[gui]\ntheme/custom="res://override.tres"\n',
    });
    const scene = openScene({ source: EMPTY, provider });
    const missing = () => scene.files().flatMap(({ path, state }) => (state === 'missing' ? [path] : []));
    const windowSize = () => scene.getNode('/root').get('content_scale_size');

    const renderer = await mountGameOf(scene);
    await vi.waitFor(() => expect(missing()).toEqual(['res://override.tres']));
    expect(await windowSize()).toEqual(variant('Vector2i(400, 200)'));

    await renderer.unmount();
    await vi.waitFor(() => expect(missing()).toEqual(['res://project.tres']));
    expect(await windowSize()).toEqual(variant('Vector2i(400, 300)'));
  });

  it.each([
    ['project.godot', { 'res://project.godot': '[t]\na=]\n', 'res://override.cfg': '[t]\nb=2\n' }],
    ['override.cfg', { 'res://project.godot': '[t]\na=1\n', 'res://override.cfg': '[t]\nb=]\n' }],
  ])('warns once of a refused %s, which the view and the scene both read', async (name, files) => {
    const warnings = await warningsWhile(async () => (await mountGame(EMPTY, filesOf(files))).unmount());

    expect(warnings).toEqual([expect.stringContaining(`Godot stops reading res://${name} at line 2`)]);
  });
});
