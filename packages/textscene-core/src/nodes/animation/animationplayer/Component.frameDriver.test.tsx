import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationPlayer } from './Component';
import { Sprite2D } from '../../2d/sprite2d/Component';
import { parseSprite2D } from '../../2d/sprite2d/parser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { AnimatedValueProvider } from '../../../r3f/contexts/AnimatedValueContext';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../../r3f/contexts/AnimationTransportContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { animationPlayerNode, LIB_LIBRARY } from './animationPlayerNode.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const SPRITE_PATH = 'Coin/Sprite2D';
const AP_PATH = 'Coin/AnimationPlayer';
const TEX = 'res://coin.png';

// On a sheet of 4 at 0.2 s, "overshoot" blends to frame 7 and "undershoot" to frame -4.
const INTERNAL: TscnInternalResource[] = [
  {
    id: 'Lib',
    type: 'AnimationLibrary',
    data: {
      _data:
        '{\n"spin": SubResource("A"),\n"still": SubResource("B"),\n"overshoot": SubResource("C"),\n"undershoot": SubResource("D")\n}',
    },
  },
  {
    id: 'A',
    type: 'Animation',
    data: {
      length: '0.4',
      'tracks/0/type': '"value"',
      'tracks/0/path': 'NodePath("Sprite2D:frame")',
      'tracks/0/keys':
        '{\n"times": PackedFloat32Array(0, 0.1, 0.2, 0.3),\n"update": 1,\n"values": [0, 1, 2, 3]\n}',
    },
  },
  { id: 'B', type: 'Animation', data: { length: '0.4' } },
  cubicFrameClip('C', '[0, 3, 3, 0]'),
  cubicFrameClip('D', '[3, 0, 0, 3]'),
];

function cubicFrameClip(id: string, values: string): TscnInternalResource {
  return {
    id,
    type: 'Animation',
    data: {
      length: '0.4',
      'tracks/0/type': '"value"',
      'tracks/0/interp': '2',
      'tracks/0/path': 'NodePath("Sprite2D:frame")',
      'tracks/0/keys': `{\n"times": PackedFloat32Array(0, 0.05, 0.35, 0.4),\n"values": ${values}\n}`,
    },
  };
}

const spriteHeading = { type: 'node', attributes: { type: 'Sprite2D', name: 'Sprite2D' } };

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

async function mount() {
  const fake = createFakeResourceLoader();
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 16, height: 16 };
  fake.textures.seed(TEX, tex);
  const sprite: TscnNode = {
    rawProperties: {},
    name: 'Sprite2D',
    type: 'Sprite2D',
    children: [],
    properties: parseSprite2D(spriteHeading, {
      texture: 'ExtResource("1")',
      hframes: '4',
      frame: '0',
    }),
  };
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: INTERNAL,
        externalResources: [{ id: '1', type: 'Texture2D', path: TEX }],
      }}
    >
      <AnimatedValueProvider>
        <AnimationTransportProvider>
          <Capture />
          {/* A named ancestor so the player's root_node (`..`) resolves. */}
          <group name="Coin">
            <NodePathProvider path={SPRITE_PATH}>
              <Sprite2D node={sprite} />
            </NodePathProvider>
            <NodePathProvider path={AP_PATH}>
              <AnimationPlayer node={animationPlayerNode({ autoplay: 'spin', libraries: LIB_LIBRARY })} />
            </NodePathProvider>
          </group>
        </AnimationTransportProvider>
      </AnimatedValueProvider>
    </SceneStack>
  );
  await settleSlots();
  return renderer;
}

/** The source rect the sprite draws, in texels: 4 texels a frame of a 16-texel sheet. */
function spriteFrameSource() {
  const [command] = onlySlot().commands;
  return command?.kind === 'rect' ? command.region.source : null;
}

function spriteFrameSourceX(): number {
  return spriteFrameSource()?.x ?? -1;
}

const settle = () => ReactThreeTestRenderer.act(async () => {});
const select = (path: string | null) => ReactThreeTestRenderer.act(async () => transport.setActivePath(path));

describe('AnimationPlayer drives Sprite2D:frame (ADR-0016)', () => {
  it('shows the authored frame while the player is not driving', async () => {
    await mount();
    expect(spriteFrameSourceX()).toBe(0); // frame 0 of 4 hframes
  });

  it('advances the sprite sheet frame while the player plays', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.25); // mixer playhead → 0.25s
    await r.advanceFrames(1, 0); // let the frame sampler read the updated playhead
    await settle();
    expect(spriteFrameSourceX()).toBe(8); // stepped frame 2 / 4
  });

  it.each([
    ['overshoot', 12],
    ['undershoot', 0],
  ])('holds the frame it shows while a cubic %s leaves the sheet', async (clip, x) => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.selectClip(clip));
    await ReactThreeTestRenderer.act(async () => transport.play());
    for (const step of [0.05, 0, 0.15, 0]) {
      await r.advanceFrames(1, step);
      await settle();
    }
    expect(spriteFrameSource()).toMatchObject({ x, y: 0 });
  });

  it('refuses a first frame that is off the sheet', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.selectClip('overshoot'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.2);
    await r.advanceFrames(1, 0);
    await settle();
    expect(spriteFrameSource()).toMatchObject({ x: 0, y: 0 });
  });

  it('releases the sprite to its authored frame on stop', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.25);
    await r.advanceFrames(1, 0);
    await settle();
    expect(spriteFrameSourceX()).toBe(8);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await settle();
    expect(spriteFrameSourceX()).toBe(0); // back to authored frame 0
  });

  it('releases the sprite when switched to a clip with no frame tracks', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.25);
    await r.advanceFrames(1, 0);
    await settle();
    expect(spriteFrameSourceX()).toBe(8); // playing spin → frame 2
    await ReactThreeTestRenderer.act(async () => transport.selectClip('still'));
    await settle();
    expect(spriteFrameSourceX()).toBe(0); // no frame tracks → authored frame 0
  });
});
