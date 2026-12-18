import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import '../../../r3f/sceneLiveTree.js';
import { parseAnimatedSprite2D } from './parser';
import { AnimatedSprite2D } from './Component';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { AnimationTransportProvider } from '../../../r3f/contexts/AnimationTransportContext';
import { HierarchyProvider } from '../../../r3f/contexts/HierarchyContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { RuntimePlaybackScope } from '../../../r3f/animation/runtimeTransport';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { openScene, type Scene } from '../../../scene/openScene';
import type { TscnNode } from '../../../parser/types';
import { onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

// Two frames at 5 fps, 0.2 s each: frame 0 is 32 wide and frame 1 is 64 wide. "once" does not loop.
const FRAMES =
  '[{"frames": [{"duration": 1.0, "texture": ExtResource("2")}, {"duration": 1.0, "texture": ExtResource("3")}], "loop": true, "name": &"right", "speed": 5.0}, {"frames": [{"duration": 1.0, "texture": ExtResource("2")}, {"duration": 1.0, "texture": ExtResource("3")}], "loop": false, "name": &"once", "speed": 5.0}]';

const SCENE = `[gd_scene format=3]

[ext_resource type="Texture2D" path="res://f0.png" id="2"]
[ext_resource type="Texture2D" path="res://f1.png" id="3"]

[sub_resource type="SpriteFrames" id="sf"]
animations = ${FRAMES}

[node name="Root" type="Node2D"]

[node name="A" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("sf")
animation = &"right"
`;

function openGame(source = SCENE): Scene {
  return openScene({
    source,
    rootScenePath: 'res://game.tscn',
    provider: { loadResource: async () => null },
  });
}

function texture(width: number): THREE.Texture {
  const made = new THREE.Texture();
  (made as unknown as { image: { width: number; height: number } }).image = { width, height: 16 };
  return made;
}

const mountedGames: Array<{ unmount(): Promise<void> }> = [];

// A game left mounted would mount its slot again in a later test.
afterEach(async () => {
  for (const game of mountedGames.splice(0)) await game.unmount();
});

async function mountGame(scene: Scene, texts: Record<string, string> = {}) {
  const fake = createFakeResourceLoader();
  fake.textures.seed('res://f0.png', texture(32));
  fake.textures.seed('res://f1.png', texture(64));
  const raw = { sprite_frames: 'SubResource("sf")', animation: '&"right"', ...texts };
  const node: TscnNode = {
    rawProperties: raw,
    name: 'A',
    type: 'AnimatedSprite2D',
    children: [],
    properties: parseAnimatedSprite2D(
      { type: 'node', attributes: { type: 'AnimatedSprite2D', name: 'A' } },
      raw
    ),
  };
  const renderer = await ReactThreeTestRenderer.create(
    <HierarchyProvider value={{ sceneGraph: null, panelId: 'p', scene }}>
      <RuntimePlaybackScope>
        <SceneStack
          loader={fake.loader}
          scene={{
            internalResources: [{ id: 'sf', type: 'SpriteFrames', data: { animations: FRAMES, id: 'sf' } }],
            externalResources: [
              { id: '2', type: 'Texture2D', path: 'res://f0.png' },
              { id: '3', type: 'Texture2D', path: 'res://f1.png' },
            ],
          }}
        >
          <AnimationTransportProvider>
            <NodePathProvider path="Root/A">
              <AnimatedSprite2D node={node} />
            </NodePathProvider>
          </AnimationTransportProvider>
        </SceneStack>
      </RuntimePlaybackScope>
    </HierarchyProvider>
  );
  mountedGames.push(renderer);
  return renderer;
}

/** The width of the frame the sprite's slot draws. */
async function frameWidth(): Promise<number> {
  await ReactThreeTestRenderer.act(async () => {});
  const [command] = onlySlot().commands;
  if (command?.kind !== 'rect') throw new Error(`expected a rect command, got ${command?.kind}`);
  return command.region.rect.w;
}

async function call(scene: Scene, method: string, ...args: (string | number)[]) {
  await ReactThreeTestRenderer.act(async () => {
    await scene.getNode('A').call(method, ...args);
  });
}

describe('AnimatedSprite2D in a running game', () => {
  it('advances the frames of the animation a call plays', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    expect(await frameWidth()).toBe(32);
    await call(scene, 'play', 'right');
    await renderer.advanceFrames(1, 0.3);
    expect(await frameWidth()).toBe(64);
  });

  it('holds its frame on pause', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'right');
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'pause');
    await renderer.advanceFrames(2, 0.2);
    expect(await frameWidth()).toBe(64);
  });

  it('returns to the first frame on stop', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'right');
    await renderer.advanceFrames(1, 0.3);
    await call(scene, 'stop');
    await renderer.advanceFrames(1, 0.3);
    expect(await frameWidth()).toBe(32);
  });

  it('stops on the last frame of an animation that does not loop', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'once');
    await renderer.advanceFrames(4, 0.2);
    expect(await frameWidth()).toBe(64);
    expect(await scene.getNode('A').call('is_playing')).toBe(false);
  });

  it('plays its autoplay animation on load, with no call', async () => {
    const scene = openGame(SCENE.replace('animation = &"right"', 'autoplay = "right"'));
    const renderer = await mountGame(scene);
    await ReactThreeTestRenderer.act(async () => {
      // The ready reads the SpriteFrames, which a busy test worker can take over a second for.
      await vi.waitFor(() => expect(scene.playback('Root/A')).not.toBeNull(), { timeout: 5000 });
    });
    await renderer.advanceFrames(1, 0.3);
    expect(await frameWidth()).toBe(64);
  });

  it('plays backwards from the last frame for play_backwards, and stops on the first', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'once');
    await renderer.advanceFrames(1, 0.1);
    expect(await frameWidth()).toBe(64);
    await renderer.advanceFrames(3, 0.2);
    expect(await frameWidth()).toBe(32);
    expect(await scene.getNode('A').call('is_playing')).toBe(false);
  });

  it('wraps a looping play backwards from the first frame to the last', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'right', -1);
    await renderer.advanceFrames(1, 0.01);
    expect(await frameWidth()).toBe(64);
  });

  it('holds the last frame of a looping play_backwards before time moves', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'right');
    await renderer.advanceFrames(1, 0);
    expect(await frameWidth()).toBe(64);
  });

  it('starts at the playhead a call set before the view mounted', async () => {
    const scene = openGame();
    await scene.getNode('A').call('play_backwards', 'once');
    const renderer = await mountGame(scene);
    await renderer.advanceFrames(1, 0.05);
    expect(await frameWidth()).toBe(64);
  });

  it('draws the frame a backwards set_frame names', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play_backwards', 'right');
    await ReactThreeTestRenderer.act(async () => {
      await scene.getNode('A').set('frame', 0);
    });
    await renderer.advanceFrames(1, 0);
    expect(await frameWidth()).toBe(32);
  });

  it('reads the frame the view drew', async () => {
    const scene = openGame();
    const renderer = await mountGame(scene);
    await call(scene, 'play', 'right');
    await renderer.advanceFrames(1, 0.3);
    expect(await scene.getNode('A').get('frame')).toBe(1);
  });

  it('scales the frame rate by speed_scale', async () => {
    const scene = openGame(SCENE.replace('animation = &"right"', 'animation = &"right"\nspeed_scale = 2.0'));
    const renderer = await mountGame(scene, { speed_scale: '2.0' });
    await call(scene, 'play', 'right');
    await renderer.advanceFrames(1, 0.15);
    expect(await frameWidth()).toBe(64);
  });
});
