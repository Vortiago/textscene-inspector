import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import '../../../r3f/sceneLiveTree.js';
import { AnimationPlayer } from './Component';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { AnimationTransportProvider } from '../../../r3f/contexts/AnimationTransportContext';
import { SelectionProvider } from '../../../r3f/contexts/SelectionContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { HierarchyProvider } from '../../../r3f/contexts/HierarchyContext';
import { RuntimePlaybackScope } from '../../../r3f/animation/runtimeTransport';
import { RegisteredNode } from '../../../r3f/testing/RegisteredNode';
import { AnimationDriverProvider } from '../../../r3f/contexts/AnimationDriverContext';
import type { TscnInternalResource } from '../../../parser/types';
import { openScene, type Scene } from '../../../scene/openScene';
import { animationPlayerNode, LIB_LIBRARY } from './animationPlayerNode.testkit';
import type { AnimationPlayerProperties } from './types';
import { AnimationCallbackModeProcess } from '../../../godot/scene/animation';

// "slide" moves Target from x=0 to x=10 over one second, once. "spin" loops, and "bounce" ping-pongs.
const SCENE = `[gd_scene format=3]

[sub_resource type="Animation" id="A"]
length = 1.0

[sub_resource type="Animation" id="B"]
length = 1.0
loop_mode = 1

[sub_resource type="Animation" id="C"]
length = 1.0
loop_mode = 2

[sub_resource type="AnimationLibrary" id="Lib"]
_data = {
&"slide": SubResource("A"),
&"spin": SubResource("B"),
&"bounce": SubResource("C")
}

[node name="Root" type="Node3D"]

[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("Lib")
}

[node name="Target" type="Node3D" parent="."]
`;

const SLIDE_KEYS =
  '{\n"times": PackedFloat32Array(0, 1),\n"values": [Vector3(0, 0, 0), Vector3(10, 0, 0)]\n}';
const INTERNAL: TscnInternalResource[] = [
  {
    id: 'Lib',
    type: 'AnimationLibrary',
    data: {
      _data: '{\n"slide": SubResource("A"),\n"spin": SubResource("B"),\n"bounce": SubResource("C")\n}',
    },
  },
  ...(
    [
      ['A', '0'],
      ['B', '1'],
      ['C', '2'],
    ] as const
  ).map(([id, loopMode]) => ({
    id,
    type: 'Animation',
    data: {
      length: '1.0',
      loop_mode: loopMode,
      'tracks/0/type': '"value"',
      'tracks/0/path': 'NodePath("Target:position")',
      'tracks/0/keys': SLIDE_KEYS,
    },
  })),
];

const AP_PATH = 'Root/AnimationPlayer';

const mounted: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>[] = [];
afterEach(async () => {
  for (const renderer of mounted.splice(0)) await renderer.unmount();
  vi.restoreAllMocks();
});

function openGame(source = SCENE): Scene {
  return openScene({
    source,
    rootScenePath: 'res://game.tscn',
    provider: { loadResource: async () => null },
  });
}

const AUTOPLAY_SCENE = SCENE.replace('libraries = {', 'autoplay = "slide"\nlibraries = {');

function game(scene: Scene, player: Partial<AnimationPlayerProperties> = {}) {
  return (
    <HierarchyProvider value={{ sceneGraph: null, panelId: 'p', scene }}>
      <RuntimePlaybackScope>
        <SceneResourcesProvider internalResources={INTERNAL}>
          <SelectionProvider>
            <AnimationTransportProvider>
              <AnimationDriverProvider>
                <group name="Root">
                  <NodePathProvider path={AP_PATH}>
                    <AnimationPlayer node={animationPlayerNode({ libraries: LIB_LIBRARY, ...player })} />
                  </NodePathProvider>
                  <RegisteredNode path="Root/Target">
                    <mesh name="Target" />
                  </RegisteredNode>
                </group>
              </AnimationDriverProvider>
            </AnimationTransportProvider>
          </SelectionProvider>
        </SceneResourcesProvider>
      </RuntimePlaybackScope>
    </HierarchyProvider>
  );
}

async function mountGame(scene: Scene, player: Partial<AnimationPlayerProperties> = {}) {
  const renderer = await ReactThreeTestRenderer.create(game(scene, player));
  mounted.push(renderer);
  return renderer;
}

async function waitForPlayback(scene: Scene) {
  await ReactThreeTestRenderer.act(async () => {
    // The ready reads the libraries' texts, which a busy test worker can take over a second for.
    await vi.waitFor(() => expect(scene.playback(AP_PATH)).not.toBeNull(), { timeout: 5000 });
  });
}

/** The properties a write leaves, which parses the node again and so gives new libraries. */
function written(player: Partial<AnimationPlayerProperties>): Partial<AnimationPlayerProperties> {
  return { ...player, libraries: structuredClone(LIB_LIBRARY) };
}

type Mounted = Awaited<ReturnType<typeof mountGame>>;

function targetX(renderer: Mounted): number {
  return renderer.scene.findByProps({ name: 'Target' }).instance.position.x;
}

async function call(scene: Scene, method: string, ...args: (string | number | boolean)[]) {
  await ReactThreeTestRenderer.act(async () => {
    await scene.getNode('AnimationPlayer').call(method, ...args);
  });
}

describe('AnimationPlayer in a running game', () => {
  it('draws the authored pose until a call plays an animation', async () => {
    const renderer = await mountGame(openGame());
    await renderer.advanceFrames(2, 0.5);
    expect(targetX(renderer)).toBeCloseTo(0);
  });

  it('plays its autoplay animation from the start on load, with no call', async () => {
    const scene = openGame(AUTOPLAY_SCENE);
    const renderer = await mountGame(scene);
    await waitForPlayback(scene);
    await renderer.advanceFrames(1, 0.5);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('logs a ready that fails for a reason other than a freed node', async () => {
    const scene = openGame();
    vi.spyOn(scene, 'readyPlayback').mockRejectedValue(new Error('unreadable library'));
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    await mountGame(scene);
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('unreadable library'))
    );
  });

  it('plays the animation a call names, with no node selected', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.5);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('holds the pose on pause and resumes from it', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.25);
    await call(scene, 'pause');
    await renderer.advanceFrames(2, 0.5);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
    await call(scene, 'play');
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('holds the pose while it is inactive, and goes on from it', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'spin');
    await renderer.advanceFrames(3, 0.1);
    await renderer.update(game(scene, written({ active: false })));
    await renderer.advanceFrames(2, 0.1);
    expect(targetX(renderer)).toBeCloseTo(3);
    await renderer.update(game(scene, written({ active: true })));
    await renderer.advanceFrames(1, 0.1);
    expect(targetX(renderer)).toBeCloseTo(4);
  });

  it('draws the start of the animation on stop, as its seek to the start does', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.5);
    await call(scene, 'stop');
    await renderer.advanceFrames(1, 0.5);
    expect(targetX(renderer)).toBeCloseTo(0, 1);
  });

  it('keeps the pose of a stop with keep_state in a view mounted after it', async () => {
    const scene = openGame();
    const first = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await first.advanceFrames(1, 0.5);
    await call(scene, 'stop', true);
    await first.unmount();
    const second = await mountGame(scene);
    await second.advanceFrames(1, 0.25);
    expect(targetX(second)).toBeCloseTo(5, 1);
  });

  it('advances a ping-pong backwards after a frame crosses its end', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.95);
    await renderer.advanceFrames(1, 0.06);
    await call(scene, 'advance', 0.005);
    expect(await scene.getNode('AnimationPlayer').get('current_animation_position')).toBeCloseTo(0.985, 3);
  });

  it('advances a paused ping-pong the way it ran before the pause', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'pause');
    await call(scene, 'advance', 0.1);
    expect(await scene.getNode('AnimationPlayer').get('current_animation_position')).toBeCloseTo(0.7, 3);
  });

  it('runs a ping-pong on its return pass in a view mounted during it', async () => {
    const scene = openGame();
    const first = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await first.advanceFrames(1, 0.9);
    await first.advanceFrames(1, 0.3);
    await first.unmount();
    const second = await mountGame(scene);
    await second.advanceFrames(1, 0.1);
    expect(targetX(second)).toBeCloseTo(7, 1);
  });

  it('plays a ping-pong forward again from where a play during its return pass finds it', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.1);
    expect(targetX(renderer)).toBeCloseTo(9, 0);
  });

  it('plays a ping-pong paused on its return pass forward again', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'pause');
    await renderer.advanceFrames(1, 0.1);
    await call(scene, 'play');
    await renderer.advanceFrames(1, 0.1);
    expect(targetX(renderer)).toBeCloseTo(9, 1);
  });

  it('keeps a ping-pong on its return pass across a new speed_scale', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await renderer.update(game(scene, { speed_scale: 2 }));
    await renderer.advanceFrames(1, 0.1);
    expect(targetX(renderer)).toBeCloseTo(6, 1);
  });

  it('runs a ping-pong on its return pass forward under a negative speed_scale', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await renderer.update(game(scene, { speed_scale: -1 }));
    await renderer.advanceFrames(1, 0.1);
    expect(targetX(renderer)).toBeCloseTo(9, 1);
  });

  it('runs a ping-pong at its own speed again after a stop on its return pass', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'stop');
    expect(scene.isPlaybackTurned(AP_PATH)).toBe(false);
  });

  it('holds a pose kept on a return pass the way it was drawn', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'bounce');
    await renderer.advanceFrames(1, 0.9);
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'stop', true);
    expect(scene.isPlaybackTurned(AP_PATH)).toBe(true);
  });

  it('holds a pose kept during a backwards play the way it was drawn', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'slide');
    await renderer.advanceFrames(1, 0.5);
    await call(scene, 'stop', true);
    expect(scene.playback(AP_PATH)?.speed).toBe(-1);
  });

  it('keeps the pose of the first stop with keep_state through a second one', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.5);
    await call(scene, 'stop', true);
    await call(scene, 'stop', true);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('keeps the pose on stop with keep_state, and plays again from the start', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.5);
    await call(scene, 'stop', true);
    await renderer.advanceFrames(1, 0.5);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
    await call(scene, 'play');
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
  });

  it('stops at the end of an animation that does not loop', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(3, 0.5);
    expect(targetX(renderer)).toBeCloseTo(10, 1);
    expect(await scene.getNode('AnimationPlayer').call('is_playing')).toBe(false);
  });

  it('plays an ended animation again from its start', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(3, 0.5);
    await call(scene, 'play');
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
  });

  it('keeps playing a looping animation past its end', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'spin');
    await renderer.advanceFrames(3, 0.5);
    expect(await scene.getNode('AnimationPlayer').call('is_playing')).toBe(true);
  });

  it('starts a stopped animation again from its start when play follows stop in one task', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(1, 0.5);
    await ReactThreeTestRenderer.act(async () => {
      const player = scene.getNode('AnimationPlayer');
      await player.call('stop');
      await player.call('play');
    });
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
  });

  it('takes the custom speed of play', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide', -1, 2);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('plays backwards from the end for play_backwards, and stops at the start', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'slide');
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(7.5, 1);
    await renderer.advanceFrames(3, 0.5);
    expect(targetX(renderer)).toBeCloseTo(0, 1);
    expect(await scene.getNode('AnimationPlayer').call('is_playing')).toBe(false);
  });

  it('starts at the playhead a call set before the view mounted', async () => {
    const scene = openGame();
    await scene.getNode('AnimationPlayer').call('play_backwards', 'slide');
    const renderer = await mountGame(scene);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(7.5, 1);
  });

  it('runs a looping animation backwards past its start', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'spin');
    await renderer.advanceFrames(3, 0.4);
    expect(targetX(renderer)).toBeCloseTo(8, 1);
    expect(await scene.getNode('AnimationPlayer').call('is_playing')).toBe(true);
  });

  it('ends at once a forward play from the end of a clip that does not loop', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide', -1, 1, true);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(10, 1);
    expect(await scene.getNode('AnimationPlayer').call('is_playing')).toBe(false);
  });

  it('moves a manual player only by advance', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene, { callback_mode_process: AnimationCallbackModeProcess.MANUAL });
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(2, 0.25);
    expect(targetX(renderer)).toBeCloseTo(0, 1);
    await call(scene, 'advance', 0.5);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(5, 1);
  });

  it('starts a view mounted during a play where the last view drew', async () => {
    const scene = openGame();
    const first = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await first.advanceFrames(1, 0.5);
    await first.unmount();
    const second = await mountGame(scene);
    await second.advanceFrames(1, 0.25);
    expect(targetX(second)).toBeCloseTo(7.5, 1);
  });

  it('reads the position the view drew', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'slide');
    await renderer.advanceFrames(2, 0.25);
    expect(await scene.getNode('AnimationPlayer').get('current_animation_position')).toBeCloseTo(0.5);
  });
  it('plays the autoplay animation of a new text again from the start', async () => {
    const scene = openGame(AUTOPLAY_SCENE);
    const renderer = await mountGame(scene);
    await waitForPlayback(scene);
    await renderer.advanceFrames(1, 0.5);
    await ReactThreeTestRenderer.act(async () => scene.setSource(`${AUTOPLAY_SCENE}\n`));
    await waitForPlayback(scene);
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
  });

  it('starts the playback of a switched-to scene at its own playhead', async () => {
    const first = openGame();
    const second = openGame();
    const renderer = await mountGame(first);
    await call(first, 'play', 'slide');
    await renderer.advanceFrames(2, 0.25);
    await call(second, 'play', 'slide');
    await ReactThreeTestRenderer.act(async () => renderer.update(game(second)));
    await renderer.advanceFrames(1, 0.25);
    expect(targetX(renderer)).toBeCloseTo(2.5, 1);
  });
});
