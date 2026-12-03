import '../../r3f/sceneLiveTree.js';
import { openScene, type Scene } from '../openScene';
import { livePathOf } from '../nodePathWalk';
import type { SceneValue } from '../variant';

export const PLAYERS = `[gd_scene format=3]

[sub_resource type="Animation" id="walk"]
length = 1.0
loop_mode = 1

[sub_resource type="Animation" id="jump"]
length = 0.5

[sub_resource type="Animation" id="bounce"]
length = 1.0
loop_mode = 2

[sub_resource type="AnimationLibrary" id="bouncing"]
_data = {
&"walk": SubResource("bounce")
}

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
}, {
"duration": 1.0,
"texture": null
}, {
"duration": 2.0,
"texture": null
}],
"loop": false,
"name": &"run",
"speed": 4.0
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

[node name="Bouncing" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("bouncing")
}

[node name="Blending" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("lib")
}
blend_times = [&"walk", &"jump", 0.25]

[node name="DefaultBlend" type="AnimationPlayer" parent="."]
libraries = {
&"": SubResource("lib")
}
playback_default_blend_time = 0.5

[node name="Sprite" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"idle"

[node name="Runner" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"run"
autoplay = "run"

[node name="Midway" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"run"
frame = 1
frame_progress = 0.5

[node name="Reverse" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("frames")
animation = &"idle"
speed_scale = -1.0
`;

export function openPlayers(source = PLAYERS): Scene {
  return openScene({
    source,
    rootScenePath: 'res://players.tscn',
    provider: { loadResource: async () => null },
  });
}

export function textOf(value: SceneValue | null): string {
  return value !== null && typeof value === 'object' ? value.text : JSON.stringify(value);
}

export function playbackOf(scene: Scene, path: string) {
  return scene.playback(livePathOf(scene.getNode(path).path));
}

/** A view draws `time` of the node's current playback, after a ping-pong end turned it where `isTurned`. */
export function draw(scene: Scene, path: string, time: number, isTurned = false): void {
  const livePath = livePathOf(scene.getNode(path).path);
  scene.drawPlayback(livePath, scene.playback(livePath)!.seeks, time, isTurned);
}

/** A view draws the end of the node's current playback, which does not loop. */
export function end(scene: Scene, path: string, time: number): void {
  draw(scene, path, time);
  const livePath = livePathOf(scene.getNode(path).path);
  scene.endPlayback(livePath, scene.playback(livePath)!.seeks);
}
