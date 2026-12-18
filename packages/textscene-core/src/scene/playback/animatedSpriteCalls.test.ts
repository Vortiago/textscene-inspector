import { describe, expect, it, vi } from 'vitest';
import { openScene } from '../openScene';
import type { Scene } from '../openScene';
import { livePathOf } from '../nodePathWalk';
import { draw, end, openPlayers, playbackOf, textOf } from './playbackScene.testkit';

/** `run` has three frames at 4 fps, the last twice as long: 0.25 s, 0.25 s and 0.5 s. */
const RUN_LENGTH = 1;

describe('AnimatedSprite2D play', () => {
  it('plays the named animation from its first frame and assigns it', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    expect(await sprite.call('is_playing')).toBe(true);
    expect(textOf(await sprite.get('animation'))).toBe('&"run"');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ animation: 'run', isPlaying: true, playhead: 0 });
  });

  it('plays its own animation for an empty name', async () => {
    const scene = openPlayers();
    await scene.getNode('Sprite').call('play');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ animation: 'idle', isPlaying: true });
  });

  it('plays its own animation on from the stored frame and frame_progress', async () => {
    const scene = openPlayers();
    await scene.getNode('Midway').call('play', 'run');
    expect(playbackOf(scene, 'Midway')).toMatchObject({ animation: 'run', playhead: 0.375 });
  });

  it('plays the autoplay animation its frames hold, which a running scene started on ready', async () => {
    const scene = openPlayers();
    expect(await scene.getNode('Runner').call('is_playing')).toBe(true);
    expect(await scene.getNode('Sprite').call('is_playing')).toBe(false);
    await scene.getNode('Runner').call('stop');
    await scene.getNode('Runner').call('play');
    expect(playbackOf(scene, 'Runner')).toMatchObject({ animation: 'run', isPlaying: true });
  });

  it("throws Godot's error for an animation the frames do not hold", async () => {
    const sprite = openPlayers().getNode('Sprite');
    await expect(sprite.call('play', 'fly')).rejects.toThrow("There is no animation with name 'fly'.");
  });

  it("names the argument Godot's conversion error is about", async () => {
    const sprite = openPlayers().getNode('Sprite');
    await expect(sprite.call('play', 'run', 'fast')).rejects.toThrow(
      'AnimatedSprite2D::play: Cannot convert argument 2 from String to float.'
    );
  });

  it('plays nothing for an animation with no frames', async () => {
    const sprite = openPlayers().getNode('Sprite');
    await sprite.call('play', 'empty');
    expect(await sprite.call('is_playing')).toBe(false);
  });

  it('holds the playhead where an ended play stopped', async () => {
    const scene = openPlayers();
    await scene.getNode('Sprite').call('play', 'run');
    end(scene, 'Sprite', RUN_LENGTH);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: false, playhead: RUN_LENGTH });
  });

  it('starts again from the first frame after it ended on the last', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    end(scene, 'Sprite', RUN_LENGTH);
    await sprite.call('play');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: true, playhead: 0 });
  });
});

describe('AnimatedSprite2D play from the end and backwards', () => {
  it('starts a new animation on its last frame for from_end', async () => {
    const scene = openPlayers();
    await scene.getNode('Sprite').call('play', 'run', 1, true);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ playhead: RUN_LENGTH, speed: 1 });
  });

  it('plays backwards from the last frame for play_backwards', async () => {
    const scene = openPlayers();
    await scene.getNode('Sprite').call('play_backwards', 'run');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({
      animation: 'run',
      isPlaying: true,
      playhead: RUN_LENGTH,
      speed: -1,
    });
  });

  it('returns to the last frame after a backwards play ended on the first', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play_backwards', 'run');
    end(scene, 'Sprite', 0);
    await sprite.call('play_backwards');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: true, playhead: RUN_LENGTH });
  });

  it('reads a negative speed_scale as a backwards play', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Reverse');
    await sprite.call('play', 'run');
    end(scene, 'Reverse', 0);
    await sprite.call('play', 'run', 1, true);
    expect(playbackOf(scene, 'Reverse')).toMatchObject({ playhead: RUN_LENGTH });
  });
});

describe('AnimatedSprite2D pause and stop', () => {
  it('holds where the view drew on pause, and returns to the first frame on stop', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    draw(scene, 'Sprite', 0.3);
    await sprite.call('pause');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: false, playhead: 0.3 });
    await sprite.call('stop');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: false, playhead: 0 });
  });
});

describe('AnimatedSprite2D frame and frame_progress', () => {
  async function running(scene: Scene) {
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    return sprite;
  }

  it('reads the frame and progress the view drew', async () => {
    const scene = openPlayers();
    const sprite = await running(scene);
    draw(scene, 'Sprite', 0.375);
    expect(await sprite.get('frame')).toBe(1);
    expect(await sprite.get('frame_progress')).toBe(0.5);
  });

  it('reads the stored frame and progress before any call', async () => {
    const scene = openPlayers();
    expect(await scene.getNode('Midway').get('frame')).toBe(1);
    expect(await scene.getNode('Midway').get('frame_progress')).toBe(0.5);
  });

  it('moves the playhead to the start of a set frame while it plays forward', async () => {
    const scene = openPlayers();
    const sprite = await running(scene);
    await sprite.set('frame', 2);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: true, playhead: 0.5 });
  });

  it('moves the playhead to the end of a set frame while it plays backwards', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play_backwards', 'run');
    await sprite.set('frame', 1);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ playhead: 0.5 });
  });

  it('reads the frame a backwards set_frame names, at full progress', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play_backwards', 'run');
    await sprite.set('frame', 0);
    expect(await sprite.get('frame')).toBe(0);
    expect(await sprite.get('frame_progress')).toBe(1);
  });

  it('clamps a set frame to the last of the animation', async () => {
    const scene = openPlayers();
    const sprite = await running(scene);
    await sprite.set('frame', 9);
    expect(await sprite.get('frame')).toBe(2);
  });

  it('moves the playhead within the frame for a set frame_progress', async () => {
    const scene = openPlayers();
    const sprite = await running(scene);
    draw(scene, 'Sprite', 0.3);
    await sprite.set('frame_progress', 0.5);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ playhead: 0.375 });
  });

  it('moves the playhead for set_frame_and_progress', async () => {
    const scene = openPlayers();
    const sprite = await running(scene);
    await sprite.call('set_frame_and_progress', 2, 0.5);
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ playhead: 0.75 });
  });

  it('stores a set frame on a sprite no call moved', async () => {
    const scene = openPlayers();
    await scene.getNode('Midway').set('frame', 2);
    expect(await scene.getNode('Midway').get('frame')).toBe(2);
    expect(await scene.getNode('Midway').get('frame_progress')).toBe(0);
  });
});

describe('AnimatedSprite2D set animation', () => {
  it('switches a playing sprite to the first frame of the new animation, and plays on', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'idle');
    await sprite.set('animation', 'run');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ animation: 'run', isPlaying: true, playhead: 0 });
    expect(textOf(await sprite.get('animation'))).toBe('&"run"');
  });

  it("stops, keeps the name and throws Godot's error for an animation the frames do not hold", async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    await expect(sprite.set('animation', 'fly')).rejects.toThrow("Animation 'fly' doesn't exist.");
    expect(await sprite.call('is_playing')).toBe(false);
    expect(textOf(await sprite.get('animation'))).toBe('&"fly"');
  });

  it('holds the name set on a sprite no call moved', async () => {
    const sprite = openPlayers().getNode('Sprite');
    await sprite.set('animation', 'run');
    expect(textOf(await sprite.get('animation'))).toBe('&"run"');
  });

  it('plays the name set on a sprite no call moved', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.set('animation', 'run');
    await sprite.call('play');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ animation: 'run', isPlaying: true });
  });
});

/** `set_sprite_frames` and `set_animation` as the texts apply them, from Godot 4.6.3's load of this scene. */
const UNNAMED = `[gd_scene format=3]

[sub_resource type="SpriteFrames" id="frames"]
animations = [{
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"run",
"speed": 4.0
}, {
"frames": [],
"loop": true,
"name": &"idle",
"speed": 5.0
}]

[sub_resource type="SpriteFrames" id="none"]
animations = []

[node name="Main" type="Node"]

[node name="Unnamed" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")

[node name="Absent" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"fly"

[node name="Above" type="AnimatedSprite2D" parent="."]
animation = &"idle"
sprite_frames = SubResource("frames")

[node name="Default" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"default"

[node name="Empty" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("none")

[node name="NoFrames" type="AnimatedSprite2D" parent="."]
`;

describe('AnimatedSprite2D animation after the scene loads', () => {
  it.each([
    ['Unnamed', 'the first animation of frames that lack the default one', '&"run"'],
    ['Absent', 'a name authored below the frames, which they lack', '&"fly"'],
    ['Above', 'the first animation where the name above the frames was cleared', '&"run"'],
    ['Default', 'an authored default name below frames that lack it', '&"default"'],
    ['Empty', 'no name for frames that hold no animation', '&""'],
    ['NoFrames', 'the default name with no frames', '&"default"'],
  ])('%s holds %s', async (node, _case, animation) => {
    const sprite = openPlayers(UNNAMED).getNode(node);
    expect(textOf(await sprite.get('animation'))).toBe(animation);
  });

  it('plays the first animation of the frames for an empty name', async () => {
    const scene = openPlayers(UNNAMED);
    await scene.getNode('Unnamed').call('play');
    expect(playbackOf(scene, 'Unnamed')).toMatchObject({ animation: 'run', isPlaying: true });
  });
});

describe('AnimatedSprite2D animation of an instanced sprite', () => {
  const SPRITE = `[gd_scene format=3]

[sub_resource type="SpriteFrames" id="frames"]
animations = [{
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"run",
"speed": 4.0
}, {
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"idle",
"speed": 5.0
}]

[node name="Sprite" type="AnimatedSprite2D"]
animation = &"idle"
sprite_frames = SubResource("frames")
`;
  const MAIN = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://sprite.tscn" id="sprite"]

[node name="Main" type="Node"]

[node name="Hero" parent="." instance=ExtResource("sprite")]
animation = &"idle"
`;

  it("holds the name an override sets after the instanced file's frames, as Godot 4.6.3 loads it", async () => {
    const scene = openScene({
      source: MAIN,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async (path) => (path === 'res://sprite.tscn' ? SPRITE : null) },
    });
    await vi.waitFor(() => expect(scene.getNodeOrNull('Hero')?.type).toBe('AnimatedSprite2D'));
    expect(textOf(await scene.getNode('Hero').get('animation'))).toBe('&"idle"');
  });
});

/** `walk` has one frame, `default` three, so a frame the setters keep reads apart from one they drop. */
const WRITES = `[gd_scene format=3]

[sub_resource type="SpriteFrames" id="frames"]
animations = [{
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"walk",
"speed": 5.0
}, {
"frames": [{
"duration": 1.0,
"texture": null
}, {
"duration": 1.0,
"texture": null
}, {
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"default",
"speed": 5.0
}]

[node name="Main" type="Node"]

[node name="FrameBelow" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
frame = 2

[node name="FrameAbove" type="AnimatedSprite2D" parent="."]
frame = 2
sprite_frames = SubResource("frames")

[node name="Autoplays" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
autoplay = "walk"
`;

/** A SpriteFrames file that holds `jump` alone. */
const JUMP_FRAMES = `[gd_resource type="SpriteFrames" format=3]

[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"jump",
"speed": 5.0
}]
`;

/** A SpriteFrames file that holds `jump`, then `walk`. */
const JUMP_WALK_FRAMES = JUMP_FRAMES.replace(
  /}]\n$/,
  '}, {"frames": [{"duration": 1.0, "texture": null}], "loop": true, "name": &"walk", "speed": 5.0}]\n'
);
const FRAMES_FILES: Record<string, string> = {
  'res://jump.tres': JUMP_FRAMES,
  'res://jump_walk.tres': JUMP_WALK_FRAMES,
};

function openWrites(): Scene {
  return openScene({
    source: WRITES,
    rootScenePath: 'res://writes.tscn',
    provider: { loadResource: async (path) => FRAMES_FILES[path] ?? null },
  });
}

describe('AnimatedSprite2D writes in the order its setters run', () => {
  it('keeps a frame written below the SpriteFrames', async () => {
    expect(await openWrites().getNode('FrameBelow').get('frame')).toBe(2);
  });

  it('drops a frame written above the SpriteFrames (animated_sprite_2d.cpp:360-362)', async () => {
    expect(await openWrites().getNode('FrameAbove').get('frame')).toBe(0);
  });

  it('picks the first animation of a SpriteFrames a call writes that lacks the held one', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('FrameBelow');
    await sprite.set('sprite_frames', await scene.load('res://jump.tres'));
    expect(textOf(await sprite.get('animation'))).toBe('&"jump"');
  });

  it('stops a playing sprite on the first animation of a SpriteFrames a call writes', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('FrameBelow');
    await sprite.call('play', 'walk');
    await sprite.set('sprite_frames', await scene.load('res://jump.tres'));
    expect(await sprite.call('is_playing')).toBe(false);
    expect(textOf(await sprite.get('animation'))).toBe('&"jump"');
  });

  it('stops a sprite its autoplay plays on a new SpriteFrames', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('Autoplays');
    expect(await sprite.call('is_playing')).toBe(true);
    await sprite.set('sprite_frames', await scene.load('res://jump_walk.tres'));
    expect(await sprite.call('is_playing')).toBe(false);
  });

  it('clears an autoplay the new SpriteFrames lacks (animated_sprite_2d.cpp:327-329)', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('Autoplays');
    await sprite.set('sprite_frames', await scene.load('res://jump.tres'));
    expect(textOf(await sprite.get('autoplay'))).toBe('""');
  });

  it('refuses a SpriteFrames call with an int, as a bound Ref<SpriteFrames> does', async () => {
    const sprite = openWrites().getNode('FrameBelow');
    await expect(sprite.call('set_sprite_frames', 5)).rejects.toThrow(
      'Cannot convert argument 1 from int to Object'
    );
    expect(await sprite.get('frame')).toBe(2);
  });

  it('plays on where a call writes the SpriteFrames the sprite holds', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('FrameBelow');
    await sprite.call('play', 'walk');
    await sprite.set('sprite_frames', (await sprite.get('sprite_frames'))!);
    expect(await sprite.call('is_playing')).toBe(true);
  });

  it('writes the frame a call sets after a call set the animation of an unmoved sprite', async () => {
    const scene = openWrites();
    const sprite = scene.getNode('FrameBelow');
    await sprite.set('animation', 'walk');
    await sprite.set('animation', 'default');
    await sprite.set('frame', 1);
    expect(playbackOf(scene, 'FrameBelow')).toBeNull();
    expect(await sprite.get('frame')).toBe(1);
  });
});

describe('the ready of a running view', () => {
  it("plays an AnimatedSprite2D's autoplay animation and assigns it", async () => {
    const scene = openPlayers();
    await scene.readyPlayback(livePathOf(scene.getNode('Runner').path));
    expect(playbackOf(scene, 'Runner')).toMatchObject({ animation: 'run', isPlaying: true, playhead: 0 });
    expect(textOf(await scene.getNode('Runner').get('animation'))).toBe('&"run"');
  });

  it('leaves the texts of the scene as they are', async () => {
    const scene = openPlayers();
    const before = scene.written();
    await scene.readyPlayback(livePathOf(scene.getNode('Runner').path));
    expect(scene.written()).toEqual(before);
  });

  it('starts the playback once for two readies of one sprite', async () => {
    const once = openPlayers();
    await once.readyPlayback(livePathOf(once.getNode('Runner').path));
    const scene = openPlayers();
    const path = livePathOf(scene.getNode('Runner').path);
    await Promise.all([scene.readyPlayback(path), scene.readyPlayback(path)]);
    // Every scene counts its seeks on one counter, so the readies add one seek after `once`'s.
    expect(playbackOf(scene, 'Runner')!.seeks).toBe(playbackOf(once, 'Runner')!.seeks + 1);
  });
});
