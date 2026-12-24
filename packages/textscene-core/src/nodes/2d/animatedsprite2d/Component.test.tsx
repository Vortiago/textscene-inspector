/**
 * AnimatedSprite2D render behaviour: resolves the current animation frame from
 * the SpriteFrames SubResource and draws it as a modulated quad. Unset sprite_frames draws
 * nothing, as Godot does, and so does a sprite_frames that is set but cannot resolve.
 */
import type { ReactElement } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseAnimatedSprite2D } from './parser';
import { AnimatedSprite2D } from './Component';
import { parseTresFile } from '../../../parser/parsedResource';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../../r3f/contexts/AnimationTransportContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { CanvasItemTextureFilter, CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import { mountedSlots, onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

/** The rect the sprite's slot draws, which is the frame's size and its cell of the texture. */
function drawnRegion() {
  const [command] = onlySlot().commands;
  if (command?.kind !== 'rect') throw new Error(`expected a rect command, got ${command?.kind}`);
  return command.region;
}

const frameWidth = () => drawnRegion().rect.w;

const heading = { type: 'node', attributes: { type: 'AnimatedSprite2D', name: 'A' } };
const TEX = 'res://frame3.png';
/** Frame 0's texture, which the loader reports as failed. */
const ABSENT_TEX = 'res://absent.png';

const ANIMATIONS =
  '[{"frames": [{"duration": 1.0, "texture": ExtResource("2")}, {"duration": 1.0, "texture": ExtResource("3")}], "loop": true, "name": &"right", "speed": 5.0}]';

/** A sprite node whose raw texts are the ones its properties parse from. */
function spriteOf(texts: Record<string, string>, children: TscnNode[] = []): TscnNode {
  return {
    rawProperties: texts,
    name: 'A',
    type: 'AnimatedSprite2D',
    children,
    properties: parseAnimatedSprite2D(heading, texts),
  };
}

async function render(rootNode: TscnNode) {
  const fake = createFakeResourceLoader();
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 32, height: 16 };
  fake.textures.seed(TEX, tex);
  fake.textures.seed(ABSENT_TEX, null);
  const renderNode = (n: TscnNode): ReactElement => (
    <AnimatedSprite2D node={n}>
      {n.children.map((c, i) => (
        <AnimatedSprite2D key={i} node={c} />
      ))}
    </AnimatedSprite2D>
  );
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[{ id: 'sf', type: 'SpriteFrames', data: { animations: ANIMATIONS, id: 'sf' } }]}
        externalResources={[
          { id: '2', type: 'Texture2D', path: ABSENT_TEX },
          { id: '3', type: 'Texture2D', path: TEX },
        ]}
      >
        {renderNode(rootNode)}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

describe('AnimatedSprite2D render', () => {
  it('draws the current frame texture as a quad with the modulate tint applied', async () => {
    await render(
      spriteOf({
        sprite_frames: 'SubResource("sf")',
        animation: '&"right"',
        frame: '1',
        modulate: 'Color(0.5, 0.5, 0.5, 1)',
      })
    );
    expect(onlySlot().texture).toBeTruthy();
    expect(frameWidth()).toBe(32);
    expect(onlySlot().finalModulate).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });

  it('draws nothing when sprite_frames is unset (animated_sprite_2d.cpp:270)', async () => {
    await render(spriteOf({}));
    expect(mountedSlots()).toHaveLength(0);
  });

  it('draws nothing when sprite_frames is null (animated_sprite_2d.cpp:270)', async () => {
    await render(spriteOf({ sprite_frames: 'null' }));
    expect(mountedSlots()).toHaveLength(0);
  });

  it('draws nothing for a frame texture that fails to load (animated_sprite_2d.cpp:275)', async () => {
    await render(spriteOf({ sprite_frames: 'SubResource("sf")', animation: '&"right"', frame: '0' }));
    expect(mountedSlots()).toHaveLength(0);
  });

  it('draws nothing when sprite_frames is set but does not resolve', async () => {
    await render(spriteOf({ sprite_frames: 'SubResource("absent")' }));
    expect(mountedSlots()).toHaveLength(0);
  });
});

describe('AnimatedSprite2D texture sampler', () => {
  const FRAMED = {
    sprite_frames: 'SubResource("sf")',
    animation: '&"right"',
    frame: '1',
  };

  it('samples nearest where texture_filter is Nearest', async () => {
    await render(spriteOf({ ...FRAMED, texture_filter: '1' }));
    expect(onlySlot().sampler.filter).toBe(CanvasItemTextureFilter.NEAREST);
  });

  it('repeats where texture_repeat is Enabled', async () => {
    await render(spriteOf({ ...FRAMED, texture_repeat: '2' }));
    expect(onlySlot().sampler.repeat).toBe(CanvasItemTextureRepeat.ENABLED);
  });
});

describe('AnimatedSprite2D playback (transport-driven)', () => {
  // Two-frame "right" at 5 fps (0.2s/frame, 0.4s loop). Distinct widths per frame.
  const FRAMES_2 =
    '[{"frames": [{"duration": 1.0, "texture": ExtResource("2")}, {"duration": 1.0, "texture": ExtResource("3")}], "loop": true, "name": &"right", "speed": 5.0}]';
  const SPRITE_PATH = 'Root/A';

  let transport: AnimationTransport;
  function Capture() {
    transport = useAnimationTransport();
    return null;
  }

  async function mount(
    frame = '0',
    frameProperties: Record<string, string> = { animations: FRAMES_2 },
    animation: string | null = '&"right"'
  ) {
    const fake = createFakeResourceLoader();
    const tex0 = new THREE.Texture();
    (tex0 as unknown as { image: { width: number; height: number } }).image = { width: 32, height: 16 };
    const tex1 = new THREE.Texture();
    (tex1 as unknown as { image: { width: number; height: number } }).image = { width: 64, height: 16 };
    fake.textures.seed('res://f0.png', tex0);
    fake.textures.seed('res://f1.png', tex1);
    const texts = { sprite_frames: 'SubResource("sf")', ...(animation ? { animation } : {}), frame };
    const scene = {
      internalResources: [{ id: 'sf', type: 'SpriteFrames', data: { id: 'sf', ...frameProperties } }],
      externalResources: [
        { id: '2', type: 'Texture2D', path: 'res://f0.png' },
        { id: '3', type: 'Texture2D', path: 'res://f1.png' },
      ],
    };
    const tree = (node: TscnNode) => (
      <SceneStack loader={fake.loader} scene={scene}>
        <AnimationTransportProvider>
          <Capture />
          <NodePathProvider path={SPRITE_PATH}>
            <AnimatedSprite2D node={node} />
          </NodePathProvider>
        </AnimationTransportProvider>
      </SceneStack>
    );
    const renderer = await ReactThreeTestRenderer.create(tree(spriteOf(texts)));
    /** Renders the node again with `written` over its texts, as a host write does. */
    const write = (written: Record<string, string>) =>
      ReactThreeTestRenderer.act(async () => renderer.update(tree(spriteOf({ ...texts, ...written }))));
    return Object.assign(renderer, { write });
  }

  const settle = () => ReactThreeTestRenderer.act(async () => {});
  const select = (path: string | null) =>
    ReactThreeTestRenderer.act(async () => transport.setActivePath(path));

  it('registers its clips with the transport only while selected', async () => {
    const r = await mount('0');
    expect(transport.clips).toEqual([]); // unselected → no Animation tab
    await select(SPRITE_PATH);
    expect(transport.hasPlayer).toBe(true);
    expect(transport.clips).toEqual(['right']);
    await r.unmount();
  });

  it('keeps the transport empty for the SpriteFrames constructor animation', async () => {
    const r = await mount('0', {});
    await select(SPRITE_PATH);
    expect(transport.hasPlayer).toBe(false);
    await r.unmount();
  });

  it('shows the authored frame while stopped — does not autoplay on select', async () => {
    await mount('1'); // authored frame 1
    expect(frameWidth()).toBe(64);
    await select(SPRITE_PATH);
    expect(frameWidth()).toBe(64); // selecting alone keeps the static authored frame
  });

  it('pre-selects the default animation the node holds over the first', async () => {
    const withDefault = FRAMES_2.replace(
      /]$/,
      ', {"frames": [{"duration": 1.0, "texture": ExtResource("3")}], "loop": true, "name": &"default", "speed": 5.0}]'
    );
    await mount('0', { animations: withDefault }, null);
    await select(SPRITE_PATH);
    expect(transport.selectedClip).toBe('default');
  });

  it('keeps the Animation tab playing through a write to another property', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.write({ position: 'Vector2(4, 0)' });
    expect(transport.playState).toBe('playing');
  });

  it('advances the frame while playing', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3); // playhead 0.3s → frame 1
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it('samples the seeked frame while paused', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await ReactThreeTestRenderer.act(async () => transport.pause());
    await ReactThreeTestRenderer.act(async () => transport.seek(0.3)); // into frame 1's window
    await r.advanceFrames(1, 0);
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it('returns to the authored frame on stop', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3);
    await settle();
    expect(frameWidth()).toBe(64); // playing → frame 1
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await settle();
    expect(frameWidth()).toBe(32); // authored frame 0
  });

  it('starts again when a stop and a play share a frame', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3);
    await settle();
    expect(frameWidth()).toBe(64);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.05);
    await settle();
    expect(frameWidth()).toBe(32);
  });

  it('stop rewinds the transport playhead to 0 (no stale flush overwrites the reset)', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3);
    await settle();
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await r.advanceFrames(2, 0.1); // frames where a (buggy) stop-edge flush would fire
    await settle();
    expect(transport.time).toBe(0); // the scrubber/timecode read 0:00 while stopped
  });

  it('advances in real time despite the WI-213 reportTime throttle (local playhead, not transport.time)', async () => {
    // Date.now barely moves in tests, so transport.time stays frozen after the first
    // commit and the throttled time would leave the playhead in frame 0. The local
    // accumulator reaches frame 1. The check stops at 0.3s, short of the 0.4s loop
    // end, because a wrap lands on either frame.
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(18, 1 / 60); // 0.3s accumulated in ~0ms of wall time
    await settle();
    expect(frameWidth()).toBe(64); // frame 1: a throttle-frozen clock stays on frame 0 (32)
  });

  it('honours the #224 preview Speed multiplier', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.setPlaybackSpeed(2));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.15); // 0.15s × 2 = 0.3s → frame 1 (at 1x it'd still be frame 0)
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it("honours the #224 Loop override: 'once' holds an authored-looping clip at its last frame", async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('once'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.55); // past the 0.4s clip end
    await settle();
    // 'auto' would wrap ((0.55 % 0.4) = 0.15s → frame 0). 'once' clamps to the
    // end and holds the last frame.
    expect(frameWidth()).toBe(64);
    await r.advanceFrames(1, 0.05);
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it('starts again on a play at the end of an animation that does not loop', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('once'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.55);
    await ReactThreeTestRenderer.act(async () => transport.pause());
    await r.advanceFrames(1, 0.1);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.05);
    await settle();
    expect(frameWidth()).toBe(32);
  });

  it('runs back from the end at a negative speed_scale', async () => {
    const r = await mount('0');
    await r.write({ speed_scale: '-1.0' });
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('once'));
    await ReactThreeTestRenderer.act(async () => transport.seek(0.4));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.05);
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it('goes on from a pause before the end of an animation that does not loop', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('once'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3);
    await ReactThreeTestRenderer.act(async () => transport.pause());
    await r.advanceFrames(1, 0.1);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.05);
    await settle();
    expect(frameWidth()).toBe(64);
  });

  it('stops driving when another node is selected', async () => {
    const r = await mount('0');
    await select(SPRITE_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.3);
    await settle();
    expect(frameWidth()).toBe(64);
    await select('Root/Other'); // deselect the sprite
    await settle();
    expect(frameWidth()).toBe(32); // back to the authored frame
  });
});

describe('AnimatedSprite2D authored-frame reactivity', () => {
  // speed 0 → not playing, so the displayed frame is the authored `props.frame`
  // and must stay reactive to live .tscn edits (the fiber is reused across an
  // edit because NodeDispatcher keys nodes by node.name).
  const STATIC_2 =
    '[{"frames": [{"duration": 1.0, "texture": ExtResource("2")}, {"duration": 1.0, "texture": ExtResource("3")}], "loop": true, "name": &"pose", "speed": 0.0}]';

  function makeFake() {
    const fake = createFakeResourceLoader();
    const tex0 = new THREE.Texture();
    (tex0 as unknown as { image: { width: number; height: number } }).image = { width: 32, height: 16 };
    const tex1 = new THREE.Texture();
    (tex1 as unknown as { image: { width: number; height: number } }).image = { width: 64, height: 16 };
    fake.textures.seed('res://f0.png', tex0);
    fake.textures.seed('res://f1.png', tex1);
    return fake;
  }

  function tree(fake: ReturnType<typeof createFakeResourceLoader>, frame: string) {
    const node = spriteOf({
      sprite_frames: 'SubResource("sf")',
      animation: '&"pose"',
      frame,
    });
    return (
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[{ id: 'sf', type: 'SpriteFrames', data: { animations: STATIC_2, id: 'sf' } }]}
          externalResources={[
            { id: '2', type: 'Texture2D', path: 'res://f0.png' },
            { id: '3', type: 'Texture2D', path: 'res://f1.png' },
          ]}
        >
          <AnimatedSprite2D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('reflects a changed authored frame on a reused fiber when not playing', async () => {
    const fake = makeFake();
    const r = await ReactThreeTestRenderer.create(tree(fake, '0'));
    expect(frameWidth()).toBe(32); // authored frame 0

    await ReactThreeTestRenderer.act(async () => {
      await r.update(tree(fake, '1')); // edit frame 0 → 1 on the same fiber
    });
    await ReactThreeTestRenderer.act(async () => {}); // settle the texture swap
    expect(frameWidth()).toBe(64); // frame 1: reactive, not frozen at 0
  });
});

/** A 64x64 top-down sheet, as the alpha-border pass leaves one: red is x and green is y. */
function coordinateSheet(): THREE.DataTexture {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i += 1) data.set([i % 64, Math.floor(i / 64), 0, 255], i * 4);
  const texture = new THREE.DataTexture(data, 64, 64);
  texture.flipY = true;
  return texture;
}

describe('AnimatedSprite2D AtlasTexture frames (sprite-sheet packing)', () => {
  // Each frame is a SubResource AtlasTexture over one 64×64 sheet: frame 0 is a
  // 16×16 cell at (0,0), frame 1 a 16×32 cell at (16,0). The shared Texture2D
  // resolver crops the cell, so the quad is sized from `image`, not a UV window.
  const ATLAS_ANIM =
    '[{"frames": [{"duration": 1.0, "texture": SubResource("Atlas_a")}, {"duration": 1.0, "texture": SubResource("Atlas_b")}], "loop": true, "name": &"spin", "speed": 5.0}]';

  async function render(frame: string) {
    const fake = createFakeResourceLoader();
    fake.textures.seed('res://atlas.png', coordinateSheet());
    const node = spriteOf({
      sprite_frames: 'SubResource("sf")',
      animation: '&"spin"',
      frame,
    });
    return ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[
            { id: 'sf', type: 'SpriteFrames', data: { animations: ATLAS_ANIM, id: 'sf' } },
            {
              id: 'Atlas_a',
              type: 'AtlasTexture',
              data: { atlas: 'ExtResource("2")', region: 'Rect2(0, 0, 16, 16)', id: 'Atlas_a' },
            },
            {
              id: 'Atlas_b',
              type: 'AtlasTexture',
              data: { atlas: 'ExtResource("2")', region: 'Rect2(16, 0, 16, 32)', id: 'Atlas_b' },
            },
          ]}
          externalResources={[{ id: '2', type: 'Texture2D', path: 'res://atlas.png' }]}
        >
          <AnimatedSprite2D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('draws the frame-0 cell at the cell size, sampling its own corner of the sheet', async () => {
    await render('0');
    const { rect, source } = drawnRegion();
    expect([rect.w, rect.h]).toEqual([16, 16]);
    expect(source).toEqual({ x: 0, y: 0, w: 16, h: 16 });
  });

  it('sizes a differently-shaped cell (frame 1 = 16×32)', async () => {
    await render('1');
    const { rect, source } = drawnRegion();
    expect([rect.w, rect.h]).toEqual([16, 32]);
    expect(source).toEqual({ x: 16, y: 0, w: 16, h: 32 });
  });
});

describe('AnimatedSprite2D external .tres SpriteFrames', () => {
  // sprite_frames = ExtResource(".tres"): the frame ExtResource ids are scoped to
  // the .tres file, not the scene, so they resolve against the file's own ext section.
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const TRES = `[gd_resource type="SpriteFrames" format=3]

[ext_resource type="Texture2D" path="res://bump.png" id="1_bump"]
[ext_resource type="Texture2D" path="res://idle.png" id="2_idle"]

[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": ExtResource("1_bump")
}],
"loop": false,
"name": &"bump",
"speed": 5.0
}, {
"frames": [{
"duration": 1.0,
"texture": ExtResource("2_idle")
}],
"loop": false,
"name": &"idle",
"speed": 5.0
}]
`;

  /** A SpriteFrames that holds only `idle`. */
  const IDLE_TRES = `[gd_resource type="SpriteFrames" format=3]

[resource]
animations = [{"frames": [], "loop": false, "name": &"idle", "speed": 5.0}]
`;

  async function render(animation: string) {
    return renderTexts({ sprite_frames: 'ExtResource("4_sf")', animation });
  }

  async function renderTexts(texts: Record<string, string>) {
    const fake = createFakeResourceLoader();
    const bump = new THREE.Texture();
    (bump as unknown as { image: { width: number; height: number } }).image = { width: 24, height: 24 };
    const idle = new THREE.Texture();
    (idle as unknown as { image: { width: number; height: number } }).image = { width: 48, height: 24 };
    fake.textures.seed('res://bump.png', bump);
    fake.textures.seed('res://idle.png', idle);
    fake.resources.seed('res://anim_player.tres', parseTresFile(TRES));
    fake.resources.seed('res://idle_only.tres', parseTresFile(IDLE_TRES));
    const node = spriteOf(texts);
    return ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[
            { id: '4_sf', type: 'SpriteFrames', path: 'res://anim_player.tres' },
            { id: '5_idle', type: 'SpriteFrames', path: 'res://idle_only.tres' },
          ]}
        >
          <AnimatedSprite2D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('renders a frame from the .tres, resolved against the file’s own ext ids', async () => {
    await render('&"idle"');
    expect(onlySlot().texture).toBeTruthy();
    expect(frameWidth()).toBe(48); // idle.png
  });

  it('selects another clip from the same .tres', async () => {
    await render('&"bump"');
    expect(frameWidth()).toBe(24); // bump.png
  });

  it('keeps the animation an earlier SpriteFrames picked (animated_sprite_2d.cpp:318-326)', async () => {
    const texts = overlayPropertyWrites(
      { sprite_frames: 'ExtResource("5_idle")' },
      { sprite_frames: 'ExtResource("4_sf")' }
    );
    await renderTexts(texts);
    await ReactThreeTestRenderer.act(async () => {});
    expect(frameWidth()).toBe(48); // idle.png, not the first clip of the later frames
  });

  it('draws the first clip for no animation, as set_sprite_frames picks it', async () => {
    await renderTexts({ sprite_frames: 'ExtResource("4_sf")' });
    expect(frameWidth()).toBe(24); // bump.png
  });

  it('draws nothing for an animation the frames lack (animated_sprite_2d.cpp:270)', async () => {
    await render('&"fly"');
    expect(mountedSlots()).toHaveLength(0);
  });

  it('draws the first clip where the animation above sprite_frames was cleared', async () => {
    await renderTexts({ animation: '&"idle"', sprite_frames: 'ExtResource("4_sf")' });
    expect(frameWidth()).toBe(24); // bump.png
  });

  it('crops an AtlasTexture that lives in the .tres, against the FILE’s own pools', async () => {
    // The cell is a sub-resource of the .tres, and its `atlas` is an ext id scoped
    // to the .tres too. Resolving either against the scene finds nothing.
    const ATLAS_TRES = `[gd_resource type="SpriteFrames" format=3]

[ext_resource type="Texture2D" path="res://sheet.png" id="1_sheet"]

[sub_resource type="AtlasTexture" id="AtlasTexture_cell"]
atlas = ExtResource("1_sheet")
region = Rect2(8, 40, 20, 12)

[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_cell")
}],
"loop": false,
"name": &"cell",
"speed": 5.0
}]
`;

    const fake = createFakeResourceLoader();
    fake.textures.seed('res://sheet.png', coordinateSheet());
    fake.resources.seed('res://anim_player.tres', parseTresFile(ATLAS_TRES));
    const node = spriteOf({
      sprite_frames: 'ExtResource("4_sf")',
      animation: '&"cell"',
    });
    await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '4_sf', type: 'SpriteFrames', path: 'res://anim_player.tres' }]}
        >
          <AnimatedSprite2D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );

    const { rect, source } = drawnRegion();
    expect([rect.w, rect.h]).toEqual([20, 12]);
    expect(source).toEqual({ x: 8, y: 40, w: 20, h: 12 });
  });

  it('renders nothing (not the missing placeholder) while the .tres is still loading', async () => {
    // No resource seeded, so useResource('Resource') stays pending. A valid,
    // loading .tres must not flash the magenta missing-resource placeholder.
    const fake = createFakeResourceLoader();
    const node = spriteOf({
      sprite_frames: 'ExtResource("4_sf")',
      animation: '&"walk"',
    });
    await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '4_sf', type: 'SpriteFrames', path: 'res://anim_player.tres' }]}
        >
          <AnimatedSprite2D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    expect(mountedSlots()).toHaveLength(0);
  });
});
