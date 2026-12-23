import { expect, it } from 'vitest';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import { sceneTables } from '../../reading/reading.testkit';
import { nodeReference, referenceKey, type ScopedReference } from '../../reading/scopedReference';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { loaderSnapshots } from '../../reading/loaderSnapshots';
import type { ResourceLoader } from '../../ResourceLoader';
import { loaderServing } from '../../testing/servingResourceLoader';
import { SPRITE_FRAMES, type SpriteFrames } from './kind';

/** Each animation by name, with its frames as the file each names, so the origins compare. */
function summary({ animations, hasAuthoredAnimations }: SpriteFrames) {
  return {
    hasAuthoredAnimations,
    animations: [...animations.values()].map(({ frames, ...rest }) => ({
      ...rest,
      frames: frames.map((frame) => frame && referenceKey(frame)),
    })),
  };
}

describeKindFromEveryOrigin([
  {
    kind: SPRITE_FRAMES,
    className: 'SpriteFrames',
    tables: '[ext_resource type="Texture2D" path="res://walk.png" id="1_walk"]',
    body: 'animations = [{"frames": [{"duration": 2.0, "texture": ExtResource("1_walk")}, {"duration": 1.0, "texture": null}], "loop": false, "name": &"walk", "speed": 8.0}]',
    summarise: summary,
    expected: {
      hasAuthoredAnimations: true,
      animations: [
        { name: 'walk', frames: ['res://walk.png', null], durations: [2, 1], fps: 8, loop: false },
      ],
    },
  },
  {
    kind: SPRITE_FRAMES,
    className: 'SpriteFrames',
    body: '',
    summarise: summary,
    expected: {
      hasAuthoredAnimations: false,
      animations: [{ name: 'default', frames: [], durations: [], fps: 5, loop: true }],
    },
  },
  {
    kind: SPRITE_FRAMES,
    className: 'SpriteFrames',
    body: 'animations = [{"frames": Array[Dictionary]([{"duration": 1.0, "texture": Resource("res://walk.png")}]), "loop": true, "name": &"walk", "speed": 8.0}]',
    summarise: summary,
    expected: {
      hasAuthoredAnimations: true,
      animations: [{ name: 'walk', frames: ['res://walk.png'], durations: [1], fps: 8, loop: true }],
    },
  },
]);

const FRAMES_FILE = `[gd_resource type="SpriteFrames" format=3]

[ext_resource type="Texture2D" path="res://file-frame.png" id="1"]

[resource]
animations = [{"frames": [{"duration": 1.0, "texture": ExtResource("1")}], "loop": true, "name": &"idle", "speed": 5.0}]
`;

const SCENE = sceneTables(`[ext_resource type="Texture2D" path="res://scene-frame.png" id="1"]
[ext_resource type="SpriteFrames" path="res://frames.tres" id="2"]`);

/** Lets each file read through the bus finish. */
async function loaded(loader: ResourceLoader, path: string): Promise<void> {
  loader.resources.request(path);
  await new Promise<void>((resolve) => setTimeout(resolve));
}

function firstFrame(frames: SpriteFrames | null): ScopedReference | null {
  return frames?.animations.get('idle')?.frames[0] ?? null;
}

it("resolves a frame texture's ExtResource in the SpriteFrames file's table, not the scene's", () => {
  const snapshot = staticSnapshot({ 'res://frames.tres': FRAMES_FILE });
  const frame = firstFrame(snapshot.read(nodeReference('ExtResource("2")', SCENE), SPRITE_FRAMES).value);

  expect(frame && referenceKey(frame)).toBe('res://file-frame.png');
});

it('gives the same value object after an unrelated file loads', async () => {
  const loader = loaderServing({
    'res://frames.tres': FRAMES_FILE,
    'res://other.tres': '[gd_resource type="Resource" format=3]\n\n[resource]\n',
  });
  await loaded(loader, 'res://frames.tres');
  const source = loaderSnapshots(loader);
  const read = () => source.current().read(nodeReference('ExtResource("2")', SCENE), SPRITE_FRAMES).value;
  const first = read();

  await loaded(loader, 'res://other.tres');

  expect(first).not.toBeNull();
  expect(read()).toBe(first);
});

it('holds no animation for a SpriteFrames whose animation list is empty', () => {
  const scene = sceneTables('[sub_resource type="SpriteFrames" id="sf"]\nanimations = []');

  expect(staticSnapshot({}).read(nodeReference('SubResource("sf")', scene), SPRITE_FRAMES)).toMatchObject({
    status: 'loaded',
    value: { animations: new Map() },
  });
});

it('declines a SpriteFrames whose animation list Godot cannot read', () => {
  const scene = sceneTables('[sub_resource type="SpriteFrames" id="sf"]\nanimations = [1.2.3]');

  expect(staticSnapshot({}).read(nodeReference('SubResource("sf")', scene), SPRITE_FRAMES)).toMatchObject({
    status: 'unavailable',
    reason: 'undecodable',
  });
});
