/**
 * animationResolver tests: render-side resolution of AnimationLibrary and
 * Animation SubResources into GodotAnimation[] (THREE-free).
 */

import { describe, it, expect } from 'vitest';
import type { TscnInternalResource } from '../../../parser/types';
import {
  hasClipsInFiles,
  hasUnreadClips,
  isLibraryKey,
  resolveAnimations,
  resolveAudioTrackPaths,
} from './animationResolver';
import type { GodotAnimation } from './animationResolver';
import type { AnimationLibraryRef, AnimationPlayerProperties } from './types';
import { TscnParser } from '../../../parser/TscnParser';
import { LINEAR_SCAN_CEILING_MS, msToRead, unclosedCalls } from '../../../godot/testing/unclosedCalls';
import { subResource } from '../../../testing/subResource';

const DEFAULT_LIB: AnimationLibraryRef[] = [{ name: '', subResourceId: 'Lib' }];

describe('resolveAnimations — library resolution (B1)', () => {
  it('resolves the AnimationLibrary._data map to its named Animations', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', {
        _data: '{\n"idle": SubResource("Anim_idle"),\n"walk": SubResource("Anim_walk")\n}',
      }),
      subResource('Animation', 'Anim_idle', { length: '1.0' }),
      subResource('Animation', 'Anim_walk', { length: '0.8' }),
    ];
    const anims = resolveAnimations(DEFAULT_LIB, internal);
    expect(anims.map((a) => a.name).sort()).toEqual(['idle', 'walk']);
  });

  it('names a clip of a named library library/clip, as animation_set does', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"walk": SubResource("A")\n}' }),
      subResource('Animation', 'A', {}),
    ];
    const anims = resolveAnimations([{ name: 'movement', subResourceId: 'Lib' }], internal);
    expect(anims.map((anim) => anim.name)).toEqual(['movement/walk']);
  });

  it('returns [] when the referenced library is absent', () => {
    expect(resolveAnimations(DEFAULT_LIB, [])).toEqual([]);
  });

  it('skips a clip whose Animation SubResource is missing', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"idle": SubResource("Anim_idle")\n}' }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)).toEqual([]);
  });
});

describe('resolveAnimations — animation scalars (B2)', () => {
  it('reads length, loop_mode and step with Godot defaults', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"idle": SubResource("A")\n}' }),
      subResource('Animation', 'A', { length: '2.5', loop_mode: '1', step: '0.05' }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim).toMatchObject({ name: 'idle', length: 2.5, loopMode: 1, step: 0.05 });
  });

  it('defaults length=1, loop_mode=0, step=0.1 when absent', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"idle": SubResource("A")\n}' }),
      subResource('Animation', 'A', {}),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim).toMatchObject({ length: 1.0, loopMode: 0, step: 0.1 });
  });

  it('reads a length below the least an animation holds as that least', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"idle": SubResource("A")\n}' }),
      subResource('Animation', 'A', { length: '0.0' }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.length).toBe(0.001);
  });
});

describe('resolveAnimations — value track parsing (B3)', () => {
  it('parses a value track: target node, property, interp and keyframe times', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"spin": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Circle:rotation")',
        'tracks/0/interp': '1',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 0.5, 1),\n"transitions": PackedFloat32Array(1, 1, 1),\n"update": 0,\n"values": [Vector3(0, 0, 0), Vector3(0, 1.5, 0), Vector3(0, 3, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toHaveLength(1);
    const t = anim.tracks[0]!;
    expect(t).toMatchObject({ type: 'value', targetPath: 'Circle', property: 'rotation', interp: 1 });
    expect(t.keys.map((k) => k.time)).toEqual([0, 0.5, 1]);
    expect(t.keys.map((k) => k.transition)).toEqual([1, 1, 1]);
  });
});

describe('resolveAnimations — the update mode of a value track', () => {
  // Godot keeps the mode inside the keys Dictionary, as `update` or the older `cont`
  // (`animation.cpp:251-262`).
  const updateModeOf = (modeFields: string) => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"flip": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Sprite:frame")',
        'tracks/0/keys': `{\n"times": PackedFloat32Array(0, 1),\n${modeFields}"values": [0, 1]\n}`,
      }),
    ];
    return resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks[0]!.updateMode;
  };

  it.each([
    ['"update": 1,\n', 1],
    ['"update": 0,\n', 0],
    ['', 0],
    ['"update": 7,\n', 3],
    ['"update": -2,\n', 0],
    ['"cont": false,\n', 1],
    ['"cont": true,\n', 0],
    ['"cont": false,\n"update": 0,\n', 0],
  ])('reads %j as mode %i', (modeFields, mode) => {
    expect(updateModeOf(modeFields)).toBe(mode);
  });
});

describe('resolveAnimations — track path spellings', () => {
  // `tracks/N/path` is a NodePath slot (`Animation::_set` hands it to
  // `track_set_path`), and `variant.cpp:746-749` lists STRING as a strict
  // source for NODE_PATH, so the bare string names the same target.
  it('reads a bare quoted track path as the NodePath spelling', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"spin": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': '"Circle:rotation"',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 0, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]).toMatchObject({ targetPath: 'Circle', property: 'rotation' });
  });
});

describe('resolveAnimations — keyframe values (B4)', () => {
  it('decodes Vector3 keyframe values to number triples', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:position")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"values": [Vector3(1, 2, 3), Vector3(4, 5, 6)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]!.keys.map((k) => k.value)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it('decodes Vector2 and scalar float keyframe values', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:position")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector2(7, -8)]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("N:rotation")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [1.5708]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]!.keys[0]!.value).toEqual([7, -8]);
    expect(anim.tracks[1]!.keys[0]!.value).toBe(1.5708);
  });

  it('decodes the `i`-suffixed vectors, which share a prefix with their float twins', () => {
    // `'Vector2i(...)'.startsWith('Vector2')` is true, so a prefix match hands the integer literal
    // to `parseVector2`, which throws and takes the whole scene down. `SubViewport.size` is
    // declared `Variant::VECTOR2I` (viewport.cpp:5579), so this is what Godot writes.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("SubViewport:size")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector2i(256, 128)]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("GridMap:cell")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3i(1, -2, 3)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]!.keys[0]!.value).toEqual([256, 128]);
    expect(anim.tracks[1]!.keys[0]!.value).toEqual([1, -2, 3]);
  });

  it('decodes Color keyframe values to RGBA quadruples (modulate fade — ADR-0017)', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Decal:modulate")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"values": [Color(1, 1, 1, 1), Color(1, 0.5, 0.25, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]!.keys.map((k) => k.value)).toEqual([
      [1, 1, 1, 1],
      [1, 0.5, 0.25, 0],
    ]);
  });
});

describe('resolveAnimations — graceful degradation (B5)', () => {
  it('skips a track with no keys but keeps the rest of the animation', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Broken:position")',
        // no keys
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("Good:position")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 0, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks.map((t) => t.targetPath)).toEqual(['Good']);
  });

  // `inf` is a legal float literal Godot writes and reloads
  // (variant_parser.cpp:150-155), outside the finite grammar the render
  // decoders read. Such a key has no value to interpolate, so the track goes
  // rather than becoming one that samples NaN for the rest of the clip.
  it('drops a value track whose FIRST key holds a non-finite component', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Fading:modulate")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"values": [Color(1, 1, 1, inf), Color(1, 1, 1, 0)]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("Good:position")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 0, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks.map((t) => t.targetPath)).toEqual(['Good']);
  });

  it('drops a value track whose non-finite component is in a LATER key', () => {
    // Every downstream shape check reads key 0, so a good first key is exactly
    // the case that reached a KeyframeTrack.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Fading:modulate")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 0.5, 1),\n"values": [Color(1, 1, 1, 1), Color(1, 1, 1, 0.5), Color(1, 1, 1, inf)]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("Good:position")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 0, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks.map((t) => t.targetPath)).toEqual(['Good']);
  });

  it('drops a value track whose key overflows the finite grammar to Infinity', () => {
    // `1e999` is ordinary digits and an exponent, so no grammar refuses it:
    // only the read result is non-finite.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:position")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 1e999, 0)]\n}',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  // `times`, `transitions` and a transform track's flat array are the same
  // channel as `values`: a non-finite one reaches a THREE `KeyframeTrack`, whose
  // interpolant divides by the span, so every sample after it is NaN.
  it('drops a value track whose TIME is non-finite', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Fading:position")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, inf),\n"values": [Vector3(0, 0, 0), Vector3(0, 1, 0)]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("Good:position")',
        'tracks/1/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(0, 0, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks.map((t) => t.targetPath)).toEqual(['Good']);
  });

  it('drops a value track whose TRANSITION is non-finite', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Fading:position")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"transitions": PackedFloat32Array(1, nan),\n"values": [Vector3(0, 0, 0), Vector3(0, 1, 0)]\n}',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  it('drops a 3D transform track whose flat array holds a non-finite component', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("N")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, inf, 0, 1, 1, 0, 1, 0)',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  it('drops a value track whose TIME is non-finite on a transform track too', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"rotation_3d"',
        'tracks/0/path': 'NodePath("N")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0, 0, 1, 1e999, 1, 0, 0, 0, 1)',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  // `values[i] ?? 0` minted a keyframe AT ZERO for every time the array did not
  // reach, which for a scalar property pins the node there for the whole clip.
  it('drops a value track whose keys dict carries no `values` at all', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:rotation")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0, 1)\n}',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  it('drops a value track with fewer values than times', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:position")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 0.5, 1),\n"values": [Vector2(0, 0), Vector2(1, 1)]\n}',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  it('drops a value track whose int component is unstorable, rather than keying 0', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("N:position")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [Vector3i(1e20, 0, 0)]\n}',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks).toEqual([]);
  });

  it('returns the animation with no tracks when a track type is unsupported', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"method"',
        'tracks/0/path': 'NodePath(".")',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toEqual([]);
  });

  it('a method track contributes nothing (not even a placeholder) alongside a resolving value track', () => {
    // A mixed clip (method call + transform track) keeps only what the
    // parser understands: the method track is filtered out during
    // resolution, never becoming a GodotTrack of any type.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"mixed": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"method"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': '{\n"times": PackedFloat32Array(0),\n"values": [{"method": &"set_modulate"}]\n}',
        'tracks/1/type': '"value"',
        'tracks/1/path': 'NodePath("Mesh:position")',
        'tracks/1/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"values": [Vector3(0, 0, 0), Vector3(0, 2, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toHaveLength(1);
    expect(anim.tracks[0]).toMatchObject({ type: 'value', targetPath: 'Mesh', property: 'position' });
  });
});

describe('resolveAnimations — 3D transform tracks (position_3d/rotation_3d/scale_3d)', () => {
  // Godot 4's dedicated 3D transform tracks store keys as a flat
  // PackedFloat32Array(time, transition, comps…), not the value-track dict,
  // and the property is implied by the track type, not a NodePath `:suffix`.
  it('decodes a position_3d flat key array to Vector3 values on the position property', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"move": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/interp': '1',
        // two keys: (time, transition, x, y, z)
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0, 0, 0.5, 1, 1, 2, 3)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toHaveLength(1);
    const t = anim.tracks[0]!;
    expect(t).toMatchObject({ type: 'position_3d', targetPath: 'Mesh', property: 'position', interp: 1 });
    expect(t.keys.map((k) => k.time)).toEqual([0, 0.5]);
    expect(t.keys.map((k) => k.value)).toEqual([
      [0, 0, 0],
      [1, 2, 3],
    ]);
  });

  it('decodes a scale_3d flat key array to Vector3 values on the scale property', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"scale_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 2, 2, 2)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]).toMatchObject({ type: 'scale_3d', property: 'scale' });
    expect(anim.tracks[0]!.keys[0]!.value).toEqual([2, 2, 2]);
  });

  it('decodes a rotation_3d flat key array to quaternion (4-component) values', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"rotation_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        // (time, transition, qx, qy, qz, qw)
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0.707107, 0, 0, 0.707107)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]).toMatchObject({ type: 'rotation_3d', property: 'quaternion' });
    expect(anim.tracks[0]!.keys[0]!.value).toEqual([0.707107, 0, 0, 0.707107]);
  });

  it('reads the per-key transition from the flat array (second component)', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': 'PackedFloat32Array(0, 0.25, 1, 1, 1)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks[0]!.keys[0]!.transition).toBe(0.25);
  });

  it('keeps the subname of a transform track on Skeleton3D:bone and the path to the node', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Skeleton/Skeleton3D:body")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0.66, 0)',
        'tracks/1/type': '"position_3d"',
        'tracks/1/path': 'NodePath("Mesh")',
        'tracks/1/keys': 'PackedFloat32Array(0, 1, 1, 2, 3)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks.map((t) => [t.targetPath, t.subnames])).toEqual([
      ['Skeleton/Skeleton3D', ['body']],
      ['Mesh', []],
    ]);
  });

  it('keeps every subname of a transform track path, for the binder to decide what they name', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"rotation_3d"',
        'tracks/0/path': 'NodePath("Skeleton3D:body:x")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0, 0, 1)',
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks.map((t) => t.subnames)).toEqual([
      ['body', 'x'],
    ]);
  });

  it('reads a path with an empty subname as a track on the node (edge case)', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Skeleton3D:")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0, 0)',
      }),
    ];
    expect(
      resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks.map((t) => [t.targetPath, t.subnames])
    ).toEqual([['Skeleton3D', []]]);
  });

  it.each([
    ['wraps when loop_wrap is absent', undefined, true],
    ['wraps when loop_wrap is true', 'true', true],
    ['does not wrap when loop_wrap is false', 'false', false],
  ])('a track %s', (_name, loopWrap, expected) => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 1, 2, 3)',
        ...(loopWrap === undefined ? {} : { 'tracks/0/loop_wrap': loopWrap }),
      }),
    ];
    expect(resolveAnimations(DEFAULT_LIB, internal)[0]!.tracks[0]!.loopWrap).toBe(expected);
  });

  it('does not treat an Object.prototype key (e.g. "constructor") as a transform track type', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"constructor"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 1, 2, 3)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toEqual([]);
  });

  it('skips a 3D transform track whose flat array is shorter than one stride', () => {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        'tracks/0/keys': 'PackedFloat32Array(0, 1)', // missing the 3 components
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toEqual([]);
  });

  it('skips a 3D transform track whose flat array is not a whole number of strides', () => {
    // `Animation::_set` refuses the write outright on `vcount % 5`
    // (`animation.cpp:163`), so the track carries no keys. Truncating to the
    // whole strides drew motion between keyframes the engine never stored.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': '"position_3d"',
        'tracks/0/path': 'NodePath("Mesh")',
        // 8 floats against a stride of 5: one whole keyframe and 3 strays.
        'tracks/0/keys': 'PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 0)',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim.tracks).toEqual([]);
  });
});

describe('resolveAnimations — end-to-end from a parsed dict-form scene', () => {
  // Regression for the symptom "AnimationPlayer shows no animations": a scene
  // using Godot 4's dictionary-form `libraries = { "": SubResource(...) }` must
  // resolve its animations through the full parse → resolve chain.
  it('resolves animations declared via the dictionary-form libraries property', () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]

[sub_resource type="Animation" id="Animation_spin"]
resource_name = "spin"
length = 1.0

[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]
_data = {
"spin": SubResource("Animation_spin")
}

[node name="AnimationPlayer" type="AnimationPlayer"]
libraries = {
"": SubResource("AnimationLibrary_1")
}
`);

    const findAp = (nodes: typeof scene.nodes): (typeof scene.nodes)[number] | undefined => {
      for (const n of nodes) {
        if (n.type === 'AnimationPlayer') return n;
        const hit = findAp(n.children);
        if (hit) return hit;
      }
      return undefined;
    };
    const ap = findAp(scene.nodes);
    const libraries = (ap?.properties as AnimationPlayerProperties).libraries;

    expect(libraries).toEqual([{ name: '', subResourceId: 'AnimationLibrary_1' }]);
    const anims = resolveAnimations(libraries, scene.internalResources);
    expect(anims.map((a) => a.name)).toEqual(['spin']);
  });

  // A Godot 4 position_3d track (flat PackedFloat32Array keys) must resolve to a
  // position track through the full parse → resolve chain.
  it('resolves a position_3d transform track from a parsed scene', () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]

[sub_resource type="Animation" id="Animation_move"]
resource_name = "move"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Mesh")
tracks/0/keys = PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 0, 2, 0)

[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]
_data = {
"move": SubResource("Animation_move")
}

[node name="AnimationPlayer" type="AnimationPlayer"]
libraries = {
"": SubResource("AnimationLibrary_1")
}
`);
    const ap = scene.nodes.find((n) => n.type === 'AnimationPlayer');
    const libraries = (ap?.properties as AnimationPlayerProperties).libraries;
    const anims = resolveAnimations(libraries, scene.internalResources);

    expect(anims).toHaveLength(1);
    const t = anims[0]!.tracks[0]!;
    expect(t).toMatchObject({ targetPath: 'Mesh', property: 'position' });
    expect(t.keys.map((k) => k.value)).toEqual([
      [0, 0, 0],
      [0, 2, 0],
    ]);
  });
});

describe('resolveAnimations — a scalar the tokenizer cannot read', () => {
  it('falls back rather than reading a prefix of it', () => {
    // `parseFloat('5abc')` is 5, so a token Godot refuses to load produced a
    // five-second clip and every keyframe time was scaled against it.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"idle": SubResource("A")\n}' }),
      subResource('Animation', 'A', { length: '5abc', step: '2abc' }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;
    expect(anim).toMatchObject({ length: 1.0, step: 0.1 });
  });
});

describe('a fractional composite keyframe', () => {
  it('keeps its fractional components, because a keyframe is not a slot write', () => {
    // `{ exact: true }` on COMPOSITE_KEYS. Without it the widened `Vector3i`
    // arm matches `Vector3(...)` first and truncates every component, so
    // `[0, 1.5, 0]` becomes `[0, 1, 0]`.
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"spin": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        length: '1.0',
        'tracks/0/type': '"value"',
        'tracks/0/path': 'NodePath("Pivot:rotation")',
        'tracks/0/keys':
          '{\n"times": PackedFloat32Array(0, 1),\n"transitions": PackedFloat32Array(1, 1),\n' +
          '"update": 0,\n"values": [Vector3(0, 0, 0), Vector3(0, 1.5, 0)]\n}',
      }),
    ];
    const anim = resolveAnimations(DEFAULT_LIB, internal)[0]!;

    expect(anim.tracks[0]!.keys.map((k) => k.value)).toEqual([
      [0, 0, 0],
      [0, 1.5, 0],
    ]);
  });
});

describe('isLibraryKey', () => {
  it.each([
    ['libraries', true],
    ['libraries/', true],
    ['libraries/extra', true],
    ['anims/walk', false],
    ['speed_scale', false],
  ])('reads %s as %s', (key, expected) => {
    expect(isLibraryKey(key)).toBe(expected);
  });
});

describe('clips in files', () => {
  const INLINE = [subResource('AnimationLibrary', 'Lib', { _data: '{\n"walk": SubResource("Walk")\n}' })];
  const LEGACY_CLIP = { 'anims/walk': 'SubResource("Walk")' };

  function besideInlineLibrary(rawProperties: Record<string, string>): Record<string, string> {
    return { 'libraries/': 'SubResource("Lib")', ...rawProperties };
  }

  it.each([
    ['a library in a file', { 'libraries/extra': 'ExtResource("1_lib")' }],
    ['the dictionary form of one', { libraries: '{\n"extra": ExtResource("1_lib")\n}' }],
  ])('are those of %s', (_what, rawProperties) => {
    const raw = besideInlineLibrary(rawProperties);
    expect(hasClipsInFiles(raw, DEFAULT_LIB, INLINE)).toBe(true);
    expect(hasUnreadClips(raw, DEFAULT_LIB, INLINE)).toBe(true);
  });

  // variant_parser.cpp:415-417 discards the space before the parenthesis.
  it.each(['ExtResource("1_walk")', 'ExtResource ("1_walk")'])(
    'are those an inline library names as %s',
    (ref) => {
      const library = subResource('AnimationLibrary', 'Lib', { _data: `{\n"walk": ${ref}\n}` });
      expect(hasClipsInFiles(besideInlineLibrary({}), DEFAULT_LIB, [library])).toBe(true);
      expect(hasUnreadClips(besideInlineLibrary({}), DEFAULT_LIB, [library])).toBe(true);
    }
  );

  it('are none of an inline library, whatever else the node loads from a file', () => {
    const raw = besideInlineLibrary({ script: 'ExtResource("2_script")' });
    expect(hasClipsInFiles(raw, DEFAULT_LIB, INLINE)).toBe(false);
    expect(hasUnreadClips(raw, DEFAULT_LIB, INLINE)).toBe(false);
  });

  // animation_mixer.cpp:59-71
  it('leave out a 3.x clip, which is unread and in no file', () => {
    const raw = besideInlineLibrary(LEGACY_CLIP);
    expect(hasClipsInFiles(raw, DEFAULT_LIB, INLINE)).toBe(false);
    expect(hasUnreadClips(raw, DEFAULT_LIB, INLINE)).toBe(true);
  });
});

describe('resolveAnimations — a disabled track', () => {
  // `Track::enabled` defaults to true (animation.h:114), `tracks/N/enabled` sets it
  // (animation.cpp:156-157), and `_update_caches` skips a disabled track (animation_mixer.cpp:689).
  function withTrackEnabled(enabled: string | undefined): TscnInternalResource[] {
    const track = {
      length: '1.0',
      'tracks/0/type': '"value"',
      'tracks/0/path': 'NodePath("Circle:position")',
      'tracks/0/keys':
        '{\n"times": PackedFloat32Array(0, 1),\n"values": [Vector3(0, 0, 0), Vector3(1, 0, 0)]\n}',
      'tracks/0/enabled': enabled,
      'tracks/1/type': '"audio"',
      'tracks/1/path': 'NodePath("Speaker")',
      'tracks/1/keys': '{\n"clips": [],\n"times": PackedFloat32Array()\n}',
      'tracks/1/enabled': enabled,
    };
    return [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', track),
    ];
  }

  it('drops a track whose enabled is false', () => {
    expect(resolveAnimations(DEFAULT_LIB, withTrackEnabled('false'))[0]!.tracks).toHaveLength(0);
  });

  it('keeps a track whose enabled is true', () => {
    expect(resolveAnimations(DEFAULT_LIB, withTrackEnabled('true'))[0]!.tracks).toHaveLength(1);
  });

  it('keeps a track that omits enabled, which defaults to true', () => {
    expect(resolveAnimations(DEFAULT_LIB, withTrackEnabled(undefined))[0]!.tracks).toHaveLength(1);
  });

  it('lists no audio target for a disabled audio track', () => {
    expect(resolveAudioTrackPaths(DEFAULT_LIB, withTrackEnabled('false'))).toEqual([]);
  });
});

describe('resolveAnimations — a crafted keys value of unclosed calls', () => {
  /** The animations one track on `path` resolves to, with `keys` as its raw keys value. */
  function resolveTrack(type: string, path: string, keys: string): GodotAnimation[] {
    const internal = [
      subResource('AnimationLibrary', 'Lib', { _data: '{\n"a": SubResource("A")\n}' }),
      subResource('Animation', 'A', {
        'tracks/0/type': `"${type}"`,
        'tracks/0/path': `NodePath("${path}")`,
        'tracks/0/keys': keys,
      }),
    ];
    return resolveAnimations(DEFAULT_LIB, internal);
  }

  it('reads a value track of unclosed times calls in linear time (edge case)', () => {
    const keys = unclosedCalls('"times":PackedFloat32Array(');
    const read = (value: string) => resolveTrack('value', 'Mesh:position', value);
    expect(read(keys)[0]!.tracks).toEqual([]);
    expect(msToRead(read, keys)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });

  it('reads a position_3d track of unclosed calls in linear time (edge case)', () => {
    const keys = unclosedCalls('PackedFloat32Array(');
    const read = (value: string) => resolveTrack('position_3d', 'Mesh', value);
    expect(read(keys)[0]!.tracks).toEqual([]);
    expect(msToRead(read, keys)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });
});
