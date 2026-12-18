/**
 * SpriteFrames decode: the `animations` dict-array literal to per-animation
 * frames and timing, with Godot's defaults and duration clamp.
 */
import { describe, it, expect } from 'vitest';
import { decodeSpriteFrames } from './decode';
import type { SpriteFramesAnimation } from './types';
import { SPRITE_FRAME_MINIMUM_DURATION } from '../../../godot/scene/spriteFramesResource.js';

/** The animations a SpriteFrames with this `animations` value decodes to, empty for none. */
function animationsOf(animations: string): Map<string, SpriteFramesAnimation> {
  return decodeSpriteFrames({ animations }, String)?.animations ?? new Map();
}

// The exact shape Godot writes.
const ANIMATIONS = `[{
"frames": [{
"duration": 1.0,
"texture": ExtResource("2")
}, {
"duration": 1.0,
"texture": ExtResource("3")
}],
"loop": true,
"name": &"right",
"speed": 5.0
}, {
"frames": [{
"duration": 1.0,
"texture": ExtResource("4")
}, {
"duration": 1.0,
"texture": ExtResource("5")
}],
"loop": false,
"name": &"up",
"speed": 8.0
}]`;

describe('decodeSpriteFrames', () => {
  it('decodes a SpriteFrames section into its animations map', () => {
    const data = decodeSpriteFrames({ animations: ANIMATIONS }, String);
    expect([...data!.animations.keys()]).toEqual(['right', 'up']);
    expect(data!.animations.get('up')!.fps).toBe(8);
  });

  it('keeps the constructor’s empty default animation when the property is absent', () => {
    const data = decodeSpriteFrames({}, String);
    expect(data?.hasAuthoredAnimations).toBe(false);
    expect([...data!.animations.entries()]).toEqual([
      ['default', { name: 'default', frames: [], durations: [], fps: 5, loop: true }],
    ]);
  });

  it('returns null when the value parses to no animations at all', () => {
    // An empty array and unparseable text are the same answer: nothing to show.
    expect(decodeSpriteFrames({ animations: '[]' }, String)).toBeNull();
    expect(decodeSpriteFrames({ animations: 'not an animations literal' }, String)).toBeNull();
  });
});

describe('the animations decodeSpriteFrames reads', () => {
  it('decodes the escapes of an animation name, as AnimatedSprite2D reads its animation', () => {
    const map = animationsOf('[{"frames": [], "loop": true, "name": &"Say \\"hi\\"", "speed": 5.0}]');
    expect([...map.keys()]).toEqual(['Say "hi"']);
  });

  it('maps each animation name to its ordered frame texture refs', () => {
    const map = animationsOf(ANIMATIONS);
    expect([...map.keys()]).toEqual(['right', 'up']);
    expect(map.get('right')!.frames).toEqual(['ExtResource("2")', 'ExtResource("3")']);
    expect(map.get('up')!.frames).toEqual(['ExtResource("4")', 'ExtResource("5")']);
  });

  it('captures per-animation speed (fps) and loop flag', () => {
    const map = animationsOf(ANIMATIONS);
    expect(map.get('right')!.fps).toBe(5);
    expect(map.get('right')!.loop).toBe(true);
    expect(map.get('up')!.fps).toBe(8);
    expect(map.get('up')!.loop).toBe(false);
  });

  it('reads a loop saved as an int, which `anim.loop = d["loop"]` converts to a bool (edge case)', () => {
    // sprite_frames.cpp:207
    const map = animationsOf('[{"frames": [], "loop": 0, "name": &"a", "speed": 5.0}]');
    expect(map.get('a')!.loop).toBe(false);
  });

  it('drops an animation dict lacking "speed" or "loop", as the loader does', () => {
    // `ERR_CONTINUE(!d.has("speed")); ERR_CONTINUE(!d.has("loop"))`
    // (sprite_frames.cpp:201-202): the dict never becomes an animation, and the
    // `Anim` struct defaults are never reached for a loaded one.
    const frames = '[{"duration": 1.0, "texture": ExtResource("9")}]';
    expect(animationsOf(`[{"frames": ${frames}, "name": &"a", "loop": true}]`).size).toBe(0);
    expect(animationsOf(`[{"frames": ${frames}, "name": &"a", "speed": 5.0}]`).size).toBe(0);
  });

  it('drops an animation dict lacking "name", keeping its neighbours', () => {
    // `ERR_CONTINUE(!d.has("name"))` (sprite_frames.cpp:200).
    const map = animationsOf(
      '[{"frames": [{"duration": 1.0, "texture": ExtResource("9")}], "loop": true, "speed": 5.0}, ' +
        '{"frames": [{"duration": 1.0, "texture": ExtResource("9")}], "loop": true, "name": &"kept", "speed": 5.0}]'
    );
    expect([...map.keys()]).toEqual(['kept']);
  });

  it('drops an animation dict lacking "frames"', () => {
    // `ERR_CONTINUE(!d.has("frames"))` (sprite_frames.cpp:203).
    const map = animationsOf('[{"loop": true, "name": &"a", "speed": 5.0}]');
    expect(map.size).toBe(0);
  });

  it('keeps an animation whose "frames" key holds no array, with zero frames', () => {
    // The key is present, so :203 passes; `Array frames = d["frames"]` of a
    // non-array Variant is an empty Array (:208), and the animation is stored.
    const map = animationsOf('[{"frames": null, "loop": true, "name": &"a", "speed": 5.0}]');
    expect(map.get('a')!.frames).toEqual([]);
  });

  it('captures per-frame durations parallel to frames', () => {
    const map = animationsOf(
      '[{"frames": [{"duration": 2.0, "texture": ExtResource("1")}, {"duration": 0.5, "texture": ExtResource("2")}], "name": &"x", "speed": 4.0, "loop": true}]'
    );
    expect(map.get('x')!.durations).toEqual([2, 0.5]);
  });

  it("clamps a zero duration to Godot's frame minimum, not to 1.0", () => {
    // `MAX(SPRITE_FRAME_MINIMUM_DURATION, (float)f["duration"])`, sprite_frames.cpp:225.
    // A 0-duration frame blinks in Godot (0.01/fps), not a full frame time.
    const map = animationsOf(
      '[{"frames": [{"duration": 0.0, "texture": ExtResource("1")}, {"duration": 1.0, "texture": ExtResource("2")}], "name": &"x", "speed": 4.0, "loop": true}]'
    );
    expect(map.get('x')!.durations).toEqual([SPRITE_FRAME_MINIMUM_DURATION, 1]);
  });

  it('falls back to 1.0 for a malformed duration (no Godot counterpart)', () => {
    const map = animationsOf(
      '[{"frames": [{"duration": 1.2.3, "texture": ExtResource("1")}], "name": &"x", "speed": 4.0, "loop": true}]'
    );
    expect(map.get('x')!.durations).toEqual([1]);
  });

  it('keeps its neighbours when one duration is written `inf`', () => {
    // `add_frame` has no is_finite guard (sprite_frames.cpp:39) and `rtos_fix`
    // spells infinity `inf`, so Godot writes this file. The scan consumes the
    // literal to stay paired with the frames. Only the value falls back.
    const map = animationsOf(
      '[{"frames": [{"duration": 3.0, "texture": ExtResource("1")}, {"duration": inf, "texture": ExtResource("2")}, {"duration": 2.0, "texture": ExtResource("3")}], "name": &"x", "speed": 4.0, "loop": true}]'
    );
    expect(map.get('x')!.durations).toEqual([3, 1, 2]);
  });

  it('keeps a frame whose texture slot is null, with its authored duration', () => {
    // `_get_animations` writes `f["texture"]` unconditionally (sprite_frames.cpp:184)
    // as `null`. `_set_animations` gates only on `f.has("texture")` (:222) and
    // `add_frame` has no null guard (:35-41), so Godot round-trips a blank frame.
    const map = animationsOf(
      '[{"frames": [{"duration": 0.5, "texture": ExtResource("1")}, {"duration": 3.0, "texture": null}, {"duration": 0.5, "texture": ExtResource("2")}], "name": &"blink", "speed": 1.0, "loop": true}]'
    );
    const blink = map.get('blink')!;
    expect(blink.frames).toEqual(['ExtResource("1")', null, 'ExtResource("2")']);
    expect(blink.durations).toEqual([0.5, 3, 0.5]);
  });

  it("reads `nil` in a texture slot the same way, the reader's other spelling", () => {
    // `variant_parser.cpp:699` takes `null` and `nil` through one arm.
    const map = animationsOf(
      '[{"frames": [{"duration": 2.0, "texture": nil}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual([null]);
    expect(map.get('x')!.durations).toEqual([2]);
  });

  it('drops a frame dict with no texture key, as the loader does', () => {
    // `ERR_CONTINUE(!f.has("texture"))` (sprite_frames.cpp:222): the dict never
    // becomes a frame, so the ones after it shift down an index.
    const map = animationsOf(
      '[{"frames": [{"duration": 1.0}, {"duration": 4.0, "texture": ExtResource("1")}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual(['ExtResource("1")']);
    expect(map.get('x')!.durations).toEqual([4]);
  });

  it('drops a frame dict with no duration key, the line below it', () => {
    // `ERR_CONTINUE(!f.has("duration"))` (sprite_frames.cpp:223).
    const map = animationsOf(
      '[{"frames": [{"texture": ExtResource("1")}, {"duration": 3.0, "texture": ExtResource("2")}], "name": &"x", "speed": 4.0, "loop": true}]'
    );
    expect(map.get('x')!.frames).toEqual(['ExtResource("2")']);
    expect(map.get('x')!.durations).toEqual([3]);
  });

  it('loads a bare resource ref as a 1.0 frame, the pre-4.0 spelling', () => {
    // `#ifndef DISABLE_DEPRECATED`: `Ref<Resource> res = frames[j]; if
    // (res.is_valid()) { Frame frame = { res, 1.0 }; … continue; }`
    // (sprite_frames.cpp:210-217), ahead of the dict read.
    const map = animationsOf(
      '[{"frames": [SubResource("1"), {"duration": 1.0}, {"duration": 2.0, "texture": SubResource("1")}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual(['SubResource("1")', 'SubResource("1")']);
    expect(map.get('x')!.durations).toEqual([1, 2]);
  });

  it('reads an ExtResource bare ref with the padding the tokenizer discards', () => {
    const map = animationsOf(
      '[{"frames": [ ExtResource( "7" ) , {"duration": 0.5, "texture": ExtResource("8")}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual(['ExtResource( "7" )', 'ExtResource("8")']);
    expect(map.get('x')!.durations).toEqual([1, 0.5]);
  });

  it('drops a bare element that is neither a ref nor a dict', () => {
    // `Ref<Resource> res = null` is invalid, and `Dictionary f = null` is an
    // empty dict with no `texture` key (sprite_frames.cpp:212, :220-222).
    const map = animationsOf(
      '[{"frames": [null, 3, {"duration": 2.0, "texture": ExtResource("1")}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual(['ExtResource("1")']);
    expect(map.get('x')!.durations).toEqual([2]);
  });

  it('does not leak nested frame dicts into the animation split', () => {
    // Two animations, not four frame-dicts.
    expect(animationsOf(ANIMATIONS).size).toBe(2);
  });

  it('handles a single-line single-animation form', () => {
    const map = animationsOf(
      '[{"frames": [{"duration": 1.0, "texture": ExtResource("9")}], "name": &"default", "speed": 5.0, "loop": true}]'
    );
    expect(map.get('default')!.frames).toEqual(['ExtResource("9")']);
  });

  it('keeps a SubResource frame ref raw for the AtlasTexture slice to resolve', () => {
    const map = animationsOf(
      '[{"frames": [{"duration": 1.0, "texture": SubResource("AtlasTexture_0ik14")}], "name": &"x", "loop": true, "speed": 5.0}]'
    );
    expect(map.get('x')!.frames).toEqual(['SubResource("AtlasTexture_0ik14")']);
  });

  it('returns empty for a malformed / empty value', () => {
    expect(animationsOf('[]').size).toBe(0);
    expect(animationsOf('').size).toBe(0);
  });
});
