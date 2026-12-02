import { describe, expect, it } from 'vitest';
import '../../r3f/sceneLiveTree.js';
import { openScene, type Scene } from '../openScene';
import { livePathOf } from '../nodePathWalk';
import type { SceneValue } from '../variant';

const PLAYERS = `[gd_scene format=3]

[sub_resource type="Animation" id="walk"]
length = 1.0

[sub_resource type="Animation" id="jump"]
length = 0.5

[sub_resource type="AnimationLibrary" id="lib"]
_data = {
&"jump": SubResource("jump"),
&"walk": SubResource("walk")
}

[sub_resource type="SpriteFrames" id="frames"]
animations = [{
"frames": [],
"loop": true,
"name": &"empty",
"speed": 5.0
}, {
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": true,
"name": &"idle",
"speed": 5.0
}, {
"frames": [{
"duration": 1.0,
"texture": null
}],
"loop": false,
"name": &"run",
"speed": 5.0
}]

[node name="Main" type="Node"]

[node name="Player" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("lib")
}

[node name="Auto" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("lib")
}
autoplay = "walk"

[node name="Sprite" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"idle"

[node name="Runner" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
autoplay = "run"
`;

function openPlayers(): Scene {
  return openScene({
    source: PLAYERS,
    rootScenePath: 'res://players.tscn',
    provider: { loadResource: async () => null },
  });
}

function textOf(value: SceneValue | null): string {
  return value !== null && typeof value === 'object' ? value.text : JSON.stringify(value);
}

function playbackOf(scene: Scene, path: string) {
  return scene.playback(livePathOf(scene.getNode(path).path));
}

describe('AnimationPlayer playback calls', () => {
  it('plays the named animation', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    expect(await player.call('is_playing')).toBe(true);
    expect(textOf(await player.get('current_animation'))).toBe('&"walk"');
    expect(playbackOf(scene, 'Player')).toMatchObject({
      animation: 'walk',
      isPlaying: true,
      playhead: 'start',
    });
  });

  it("throws Godot's error for an animation no library holds", async () => {
    const player = openPlayers().getNode('Player');
    await expect(player.call('play', 'fly')).rejects.toThrow('Animation not found: fly.');
  });

  it('plays the assigned animation again for an empty name', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'jump');
    await player.call('stop');
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({
      animation: 'jump',
      isPlaying: true,
      playhead: 'start',
    });
  });

  it('plays the autoplay animation for an empty name, which a running scene assigned on ready', async () => {
    const scene = openPlayers();
    await scene.getNode('Auto').call('play');
    expect(playbackOf(scene, 'Auto')).toMatchObject({ animation: 'walk', isPlaying: true });
  });

  it('holds the playhead on pause and resumes from it', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('pause');
    expect(await player.call('is_playing')).toBe(false);
    expect(textOf(await player.get('current_animation'))).toBe('&""');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: false, playhead: 'held' });
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 'held' });
  });

  it('returns the playhead to the start on stop, and keeps the pose with keep_state', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('stop');
    expect(playbackOf(scene, 'Player')).toMatchObject({
      isPlaying: false,
      playhead: 'start',
      isPoseKept: false,
    });
    await player.call('play', 'walk');
    await player.call('stop', true);
    expect(playbackOf(scene, 'Player')).toMatchObject({ playhead: 'start', isPoseKept: true });
  });

  it('keeps playing a playing animation that is played again', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    const seeks = playbackOf(scene, 'Player')!.seeks;
    await player.call('play', 'walk');
    expect(playbackOf(scene, 'Player')!.seeks).toBe(seeks);
  });

  it('starts an ended animation again from its start', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'jump');
    const { seeks } = playbackOf(scene, 'Player')!;
    scene.endPlayback(livePathOf(player.path), seeks);
    expect(await player.call('is_playing')).toBe(false);
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({
      isPlaying: true,
      playhead: 'start',
      seeks: seeks + 1,
    });
  });

  it('takes the custom speed of play', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play', 'walk', -1, 2);
    expect(playbackOf(scene, 'Player')!.speed).toBe(2);
  });

  it('refuses a blend and a play from the end, which this release does not port', async () => {
    const player = openPlayers().getNode('Player');
    await expect(player.call('play', 'walk', 0.5)).rejects.toThrow('custom_blend');
    await expect(player.call('play', 'walk', -1, 1, true)).rejects.toThrow('from_end');
  });

  it('tells an observer of the player that a call moved its playback', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    let heard = 0;
    scene.observe(player.path, () => heard++);
    await player.call('play', 'walk');
    await Promise.resolve();
    expect(heard).toBe(1);
  });

  it('frees the playback with a new text', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play', 'walk');
    scene.setSource(`${PLAYERS}\n`);
    expect(playbackOf(scene, 'Player')).toBeNull();
  });
});

describe('AnimatedSprite2D playback calls', () => {
  it('plays the named animation and assigns it', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    expect(await sprite.call('is_playing')).toBe(true);
    expect(textOf(await sprite.get('animation'))).toBe('&"run"');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({
      animation: 'run',
      isPlaying: true,
      playhead: 'start',
    });
  });

  it('plays its own animation for an empty name', async () => {
    const scene = openPlayers();
    await scene.getNode('Sprite').call('play');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ animation: 'idle', isPlaying: true });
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

  it('plays nothing for an animation with no frames', async () => {
    const sprite = openPlayers().getNode('Sprite');
    await sprite.call('play', 'empty');
    expect(await sprite.call('is_playing')).toBe(false);
  });

  it('holds on pause and returns to the first frame on stop', async () => {
    const scene = openPlayers();
    const sprite = scene.getNode('Sprite');
    await sprite.call('play', 'run');
    await sprite.call('pause');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: false, playhead: 'held' });
    await sprite.call('stop');
    expect(playbackOf(scene, 'Sprite')).toMatchObject({ isPlaying: false, playhead: 'start' });
  });
});

describe('the ready of a running view', () => {
  async function ready(scene: Scene, path: string) {
    await scene.readyPlayback(livePathOf(scene.getNode(path).path));
  }

  it("plays an AnimationPlayer's autoplay animation from its start", async () => {
    const scene = openPlayers();
    await ready(scene, 'Auto');
    expect(playbackOf(scene, 'Auto')).toMatchObject({
      animation: 'walk',
      isPlaying: true,
      playhead: 'start',
    });
  });

  it('plays nothing on a player with no autoplay', async () => {
    const scene = openPlayers();
    await ready(scene, 'Player');
    expect(playbackOf(scene, 'Player')).toBeNull();
  });

  it('keeps the playback a call left before the view mounted', async () => {
    const scene = openPlayers();
    await scene.getNode('Auto').call('stop');
    await ready(scene, 'Auto');
    expect(playbackOf(scene, 'Auto')).toMatchObject({ isPlaying: false });
  });

  it("plays an AnimatedSprite2D's autoplay animation and assigns it", async () => {
    const scene = openPlayers();
    await ready(scene, 'Runner');
    expect(playbackOf(scene, 'Runner')).toMatchObject({
      animation: 'run',
      isPlaying: true,
      playhead: 'start',
    });
    expect(textOf(await scene.getNode('Runner').get('animation'))).toBe('&"run"');
  });
});
